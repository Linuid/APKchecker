// LAN Multiplayer: the host runs the online server's own rooms (server/online.js, untouched) in a
// Web Worker of its game page (lan/host-worker.js). This module stands in for what online.js takes
// from Node: Buffer (LanBuffer, a Uint8Array with the few Buffer methods it uses), node:crypto's
// randomBytes and randomInt, node:fs's readFileSync (the game files it reads, fetched beforehand:
// preload), node:path's join, and from the ws package the readyState numbers and a WebSocketServer
// that takes the connections the hub hands it as they are (lan/room-host.js makes them). The
// online server's extras are left out: the WebRTC fast lane (FastLanes says it is off, so every
// player's cars go on the WebSocket: on a LAN that is quick enough), the hand-over between server
// processes and the tests' network emulation. lan/room-loader.js points online.js's imports here.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Bytes, as Node's Buffer has them for online.js: from text (UTF-8 or base64), bytes or an
 * ArrayBuffer, joined with concat, printed with toString ('utf8', 'hex' or 'base64'). */
export class LanBuffer extends Uint8Array {
  static from(value, encoding = 'utf8') {
    if (typeof value === 'string') {
      if (encoding === 'base64') {
        const text = atob(value);
        const out = new LanBuffer(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
        return out;
      }
      const bytes = encoder.encode(value);
      return new LanBuffer(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    if (value instanceof ArrayBuffer) return new LanBuffer(value);
    const out = new LanBuffer(value.length);
    out.set(value);
    return out;
  }

  static alloc(size) {
    return new LanBuffer(size);
  }

  static concat(list) {
    const out = new LanBuffer(list.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of list) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  static isBuffer(value) {
    return value instanceof LanBuffer;
  }

  toString(encoding = 'utf8') {
    if (encoding === 'hex') return Array.from(this, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (encoding === 'base64') {
      let text = '';
      for (let i = 0; i < this.length; i += 0x8000) text += String.fromCharCode(...this.subarray(i, i + 0x8000));
      return btoa(text);
    }
    return decoder.decode(this);
  }

  equals(other) {
    if (!other || other.length !== this.length) return false;
    for (let i = 0; i < this.length; i++) if (this[i] !== other[i]) return false;
    return true;
  }
}

// ---- node:crypto ---------------------------------------------------------------------------------

export function randomBytes(size) {
  return crypto.getRandomValues(new LanBuffer(size));
}

/** A whole number in [0, max), every one as likely (draws past the last whole multiple of max are
 * drawn again). */
export function randomInt(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw); while (draw[0] >= limit);
  return draw[0] % max;
}

// ---- node:fs and node:path -----------------------------------------------------------------------

const files = new Map();               // path (as online.js joins it) -> its text

/** The files readFileSync can give, as { 'assets/ui/garage.json': text, ... }. */
export function preload(texts) {
  for (const [path, text] of Object.entries(texts)) files.set(clean(path), text);
}

export function readFileSync(path) {
  const text = files.get(clean(path));
  if (text === undefined) throw Object.assign(new Error(`ENOENT: no such file, open '${path}'`), { code: 'ENOENT' });
  return text;
}

export function join(...parts) {
  return parts.filter(Boolean).join('/').replace(/\/{2,}/g, '/');
}

const clean = (path) => String(path).replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');

// ---- ws ------------------------------------------------------------------------------------------

export const WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };

/** online.js's WebSocketServer: its upgrade() hands over a connection the hub already made. */
export class WebSocketServer {
  on() {}

  handleUpgrade(req, ws, head, done) {
    done(ws);
  }
}

// ---- the online server's extras, off on a LAN ----------------------------------------------------

/** No WebRTC here: a browser asking for it hears so (rtc { off }) and keeps to its WebSocket. */
export class FastLanes {
  constructor({ reply }) {
    this.reply = reply;
  }

  signal(client) {
    this.reply(client, { t: 'rtc', off: 'off' });
  }

  send() {
    return false;
  }

  close() {}

  handOver() {}
}

export function holdReads() {}

export function emulationFromEnv() {
  return null;
}

export function lagWatch() {}

export function parse() {
  return null;
}

export class Link {}

/** What online.js expects of Node's globals: Buffer, process.env (empty: the defaults), setImmediate,
 * and timers with unref() (a worker's are numbers). */
export function installGlobals() {
  globalThis.Buffer ??= LanBuffer;
  globalThis.process ??= { env: {} };
  globalThis.setImmediate ??= (fn, ...args) => setTimeout(fn, 0, ...args);
  if (!Number.prototype.unref) {
    Object.defineProperty(Number.prototype, 'unref', { value() { return this; }, configurable: true });
  }
}
