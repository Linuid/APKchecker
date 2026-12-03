// LAN Multiplayer: the host's worker between the hub and the online server's rooms. The hub (the
// app's own small server: Rust in the Windows app, Java in the Android one, server/lan-hub.js for
// start.bat) takes the players' WebSockets on the LAN and passes everything on one WebSocket to the
// worker, as frames (the hub's protocol, docs/superpowers/plans/2026-11-12-lan-multiplayer.md):
//   hub -> here  1 id address   a player connected      here -> hub  2 id text    to the player
//                2 id text      it sent text                         3 id bytes   to the player
//                3 id bytes     it sent bytes                        4 id code reason   hang up
//                4 id           its socket ended                     5 kind n id... data   to n players
// (id: 4 bytes, big-endian). Each player is a HubSocket here, which acts as the ws package's
// WebSocket does for online.js (on, send, close, terminate, ping, readyState, bufferedAmount): online.js
// takes it through its own upgrade(), as it takes a browser's connection on the live server.
// online.js sends a message to every player of a room one after the other, the same bytes each time:
// what it sends in one go is held to the end of it (a microtask) and the same bytes to several
// players in a row go as one frame (5), so the worker sends a room's states once, not once a player.
import { LanBuffer, WebSocket } from './node-shims.js';

const OPEN = 1;
const TEXT = 2;
const BINARY = 3;
const CLOSE = 4;
const MULTI = 5;
const MULTI_MAX = 255;               // players in one frame 5 (its count is a byte)
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A player's connection through the hub, as online.js sees it (a ws WebSocket). */
class HubSocket {
  constructor(host, id) {
    this.host = host;
    this.id = id;
    this.readyState = WebSocket.OPEN;
    this.bufferedAmount = 0;          // (the hub keeps no count: a LAN is never far behind)
    this.handlers = new Map();
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
    return this;
  }

  emit(type, ...args) {
    for (const fn of this.handlers.get(type) ?? []) fn(...args);
  }

  send(data, options) {
    if (this.readyState !== WebSocket.OPEN) return;
    this.host.queue(this.id, data, options?.binary ?? typeof data !== 'string');
  }

  /** Hangs up (the hub closes the player's WebSocket with this code); 'close' comes once the hub
   * says the socket has ended, as ws's does after the closing handshake. */
  close(code = 1000, reason = '') {
    if (this.readyState !== WebSocket.OPEN) return;
    this.readyState = WebSocket.CLOSING;
    this.host.hangUp(this.id, code, reason);
  }

  terminate() {
    this.close(1001, 'gone');
  }

  /** online.js's upgrade() answers a server too busy for one more on the raw socket. */
  end() {
    this.close(1013, 'busy');
  }

  /** The heartbeat: the hub itself pings the players and ends the sockets that stop answering. */
  ping() {
    if (this.readyState === WebSocket.OPEN) queueMicrotask(() => this.emit('pong'));
  }
}

export class RoomHost {
  /** online: the online server's Online; send(frame): a frame (Uint8Array) or a text message to
   * the hub; app: this game's version, told in the beacon. */
  constructor(online, send, { app = null } = {}) {
    this.online = online;
    this.send = send;
    this.app = app;
    this.sockets = new Map();        // id -> HubSocket
    this.outbox = [];                // [id, data, binary] sent since the last flush
  }

  /** A frame from the hub. */
  frame(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length < 5) return;
    const id = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1);
    const rest = bytes.subarray(5);
    switch (bytes[0]) {
      case OPEN: {
        const socket = new HubSocket(this, id);
        this.sockets.set(id, socket);
        this.online.upgrade({ socket: { remoteAddress: decoder.decode(rest) }, headers: {} }, socket, null);
        return;
      }
      case TEXT:
      case BINARY: {
        const socket = this.sockets.get(id);
        if (socket && socket.readyState !== WebSocket.CLOSED) {
          socket.emit('message', new LanBuffer(rest.buffer, rest.byteOffset, rest.byteLength), bytes[0] === BINARY);
        }
        return;
      }
      case CLOSE:
        this.#ended(id);
    }
  }

  /** The hub is gone: every player's socket has ended with it. */
  closeAll() {
    for (const id of [...this.sockets.keys()]) this.#ended(id);
    this.outbox = [];
  }

  /** What the hub tells the LAN about the host's room (its row in the room list, and this game's
   * version), or null without one. */
  beacon() {
    const room = this.online.rooms.values().next().value;
    return room ? { ...room.entry(), app: this.app } : null;
  }

  queue(id, data, binary) {
    if (!this.outbox.length) queueMicrotask(() => this.#flush());
    this.outbox.push([id, data, binary]);
  }

  hangUp(id, code, reason) {
    this.#flush();                   // what was said before it goes first
    const text = encoder.encode(reason);
    const out = new Uint8Array(7 + text.length);
    const view = new DataView(out.buffer);
    out[0] = CLOSE;
    view.setUint32(1, id);
    view.setUint16(5, code);
    out.set(text, 7);
    this.send(out);
  }

  #ended(id) {
    const socket = this.sockets.get(id);
    if (!socket) return;
    this.sockets.delete(id);
    socket.readyState = WebSocket.CLOSED;
    socket.emit('close', 1000, '');
  }

  /** What was sent in one go: the same bytes to several players in a row as one frame. */
  #flush() {
    const out = this.outbox;
    this.outbox = [];
    for (let i = 0; i < out.length;) {
      const [, data, binary] = out[i];
      const ids = [];
      while (i < out.length && out[i][1] === data && out[i][2] === binary && ids.length < MULTI_MAX) ids.push(out[i++][0]);
      this.send(frameOf(ids, typeof data === 'string' ? encoder.encode(data) : data, binary ? BINARY : TEXT));
    }
  }
}

/** Frame 2 or 3 for one player, frame 5 for several. */
function frameOf(ids, payload, kind) {
  if (ids.length === 1) {
    const out = new Uint8Array(5 + payload.length);
    out[0] = kind;
    new DataView(out.buffer).setUint32(1, ids[0]);
    out.set(payload, 5);
    return out;
  }
  const head = 3 + 4 * ids.length;
  const out = new Uint8Array(head + payload.length);
  const view = new DataView(out.buffer);
  out[0] = MULTI;
  out[1] = kind;
  out[2] = ids.length;
  ids.forEach((id, i) => view.setUint32(3 + 4 * i, id));
  out.set(payload, head);
  return out;
}
