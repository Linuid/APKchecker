// The browser's side of online play (server/online.js is the server's): this tab's one WebSocket
// to the server's /net, the server's clock, and the server's messages as events.
//
//   const net = new NetClient();
//   await net.connect(name);                        // resolves with this player's id once welcomed
//   net.watchRooms(true);                           // the public rooms: 'rooms' now and on every change
//   const room = await net.create(name, choice, { name: 'Beach Party', public: true });
//                                                   // or: await net.join(code, name, choice)
//   net.on('room', (room) => ...);                  // the room changed (net.room is always the last)
//   net.choose(choice); net.ready(true); net.setTrack(id); net.setAi(on); net.start(); ...
//   net.kick(id);                                   // the host's: that player out of the room
//   net.sendFast(bytes); net.on('fast', ({ from, data }) => ...);   // the race's best-effort lane
//
// What the handlers of each event get:
//   'rooms'    the room list [{ code, name, host (its name), hostDriver, players, max, track, phase,
//              open, created }]: public rooms only, open ones first, then fuller, then newer
//   'room'     the room { code, name, public, max, open, host, phase, track, ai, mode, cup, champ,
//              players: [{ id, name, choice, ready, connected }] }
//   'race'     the race { track, laps, host, grid: [{ slot, id, name, choice, ai, owner }], cup }
//   'results'  the results [{ id, name, ai, choice, time }] (time: s after "Go!!", null: didn't finish);
//              the room is back in its lobby with them (a 'room' follows), open to new players
//              A cup's race (mode 'cup'): race.cup is { id, name, event, events }; each results row
//              has its points and dnf, and net.race.champ holds the results' champ (the cup's
//              standings, the next race: see server/online.js); between its races the room is in
//              phase 'results' until every player has pressed Continue (net.next()).
//   'go' { startAt }, 'dnf' { at } (the first player is home: the server ms the cars still racing
//   are out), 'state' { from, time, cars }, 'event' { from, e, ... }, 'host' { id },
//   'left' { id }, 'error' { code, message }: the server's message itself (code 'update': the
//              room's track is one a player's game lacks; that player and the host hear it)
//   'kicked' { by, room }: the host took this player out of the room (by: the host's name, room:
//              the room's); net.room is null: out of it, the connection still open
//   'fast' { from, data }: a fast packet from another player of the room (from: its player id,
//              data: an ArrayBuffer, as that player's net.sendFast gave it); see sendFast
//   'close' { code, reason }: the connection dropped (not after net.close()) and couldn't come back
//   'reconnecting', 'resumed': in a room, the connection dropped and the page is getting it back
//              (the server keeps this player's seat 30 s: server/online.js resume); the race goes on
//              meanwhile (the cars still flow on the WebRTC lane if that stayed up), and what must
//              reach the server (a finish, loaded, next...) waits and goes once it is back
//              ('resumed'); if it can't be, 'close' as above
// A create or join that the server refuses rejects with an Error whose code is the server's
// ('not-found', 'full', 'started', 'bad-name', 'kicked': the host took this player out of that
// room a moment ago), or 'closed' / 'timeout' if no answer came.
//
// The clock: every 2 s (and a few times at once after connecting) the page pings the server and
// works out how far the server's clock is ahead of the page's from the answer: the server's time
// minus the middle of the round trip. serverNow() uses the median of the last 8, and latency is
// the median round trip.
import { VERSION } from '../version.js';
import { TAB } from './presence.js';
import { RtcLane } from './rtc-lane.js';
import { serverUrl } from './server-url.js';

const PING_EVERY = 2000;             // ms
const QUICK_PINGS = 4;               // right after connecting, 250 ms apart: the clock is good at once
const SAMPLES = 8;                   // the clock: the median of the last 8 pings
const ANSWER_WAIT = 10000;           // ms for the server to answer connect, create or join
const MAX_MESSAGE = 32 * 1024;       // the server drops bigger messages
// the server disconnects a browser sending over 60 messages a second: states go at 30 at most
const STATE_RATE = 30;               // a second, on average
const STATE_BURST = 10;              // a few sooner are fine (a frame late, then one early)
const REQUEST_ERRORS = new Set(['not-found', 'full', 'started', 'bad-name', 'kicked']);   // refusing create or join
const ROOM_MESSAGES = new Set(['room', 'race', 'go', 'dnf', 'state', 'event', 'host', 'left', 'results']);
// The fast lane (server/online.js v5): FAST, then the data; from the server FAST, the sender id's
// length, the id, the data
const FAST = 1;
const FAST_MAX = 1200;               // bytes of data at most
const FAST_BEHIND = 16 * 1024;       // bytes still to send on the WebSocket: fast packets are skipped
// coming back after the connection dropped in a room (the server keeps the seat RESUME_WAIT, 30 s)
const RESUME_FOR = 28000;            // ms of tries, from the drop
const RESUME_TRIES = [0, 500, 1000, 1500, 2000, 3000];   // ms before each try, then the last again
const RESUME_ANSWER = 4000;          // ms for a try's welcome
const KEEP_WHILE_AWAY = new Set(['event', 'loaded', 'next', 'ready', 'choose']);   // sent once back
const OUTBOX_MAX = 100;
// a LAN game's host ended it (its hub says so as it hangs up: lan/host.js): nothing to come back to
const HOST_LEFT = 'host left';
// a ping check this much late: this page stalled (a track loading), not the host: not counted
const LATE_CHECK = 1000;             // ms

/** An Error carrying the server's code (error.code). */
function netError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The page's clock in ms: steady (not moved when the computer's clock is set). */
const now = () => performance.timeOrigin + performance.now();

export class NetClient {
  /** url: another server's WebSocket (a LAN game's, the tests'); by default the page's own /net.
   * tracks: the ids of the tracks this game has, said in hello (a room on one it lacks: error update).
   * silentAfter: a LAN game's (ms; 0: off): nothing heard from the server for this long, pings and
   * all, counts as a dropped connection. A LAN host's app frozen in the background, its battery
   * gone or off the Wi-Fi never closes its players' connections: they would wait forever. */
  constructor({ url = null, tracks = null, silentAfter = 0 } = {}) {
    this.url = url;
    this.tracks = tracks;
    this.silentAfter = silentAfter;
    this.heardAt = 0;                // when the server was last heard (silentAfter)
    this.pingDue = 0;                // when the next ping (and silence check) was due
    this.id = null;                  // this player's id (from the welcome of the last connection)
    this.name = null;                // the name it said hello with
    this.token = null;               // its secret for coming back after a drop (from the welcome)
    this.resuming = null;            // coming back: { since, tries, timer, answer }
    this.outbox = [];                // what waits for the connection to come back
    this.connected = false;
    this.room = null;                // the last room state (null outside a room)
    this.rooms = null;               // the last room list (null before the first)
    this.race = null;                // the last race message's race, with its startAt ('go') and
                                     // results once they come; kept until the next race or leaving
    this.latency = 0;                // ms: the round trip to the server (median)
    this.offset = 0;                 // ms: the server's clock minus the page's (median)
    this.socket = null;
    this.listeners = new Map();      // event type -> its handlers
    this.offsets = [];               // the last pings' clock offsets and round trips
    this.trips = [];
    this.connecting = null;          // connect()'s promise
    this.welcome = null;             // connect() waiting for the welcome: { resolve, reject, timer, sentAt }
    this.pending = [];               // create and join waiting for their answer
    this.pinger = 0;
    this.tokens = STATE_BURST;       // states that may go now
    this.tokensAt = 0;
    // the fast lane's WebRTC way (net/rtc-lane.js): tried once in a room
    this.rtc = new RtcLane({
      send: (msg) => this.#send(msg),
      deliver: (buffer) => this.receiveFast(buffer),
      ready: () => this.connected && Boolean(this.room),
    });
  }

  /** The fast lane's way now: 'webrtc' (the data channel answers) or 'ws' (the WebSocket). */
  get fastKind() {
    return this.rtc.live ? 'webrtc' : 'ws';
  }

  /** ms: the round trip on the fast lane's way now (the data channel's, or the WebSocket's). */
  get fastLatency() {
    return this.rtc.live && this.rtc.latency !== null ? this.rtc.latency : this.latency;
  }

  /** Opens the connection and says hello. Resolves with this player's id once the server has
   * welcomed it; rejects (error.code 'closed' or 'timeout') if it can't get through. */
  connect(name) {
    if (this.connecting) return this.connecting;
    this.name = name;
    this.connecting = new Promise((resolve, reject) => {
      let socket;
      try {
        socket = new WebSocket(this.url ?? serverUrl());
      } catch (error) {
        this.connecting = null;
        reject(netError('closed', error.message));
        return;
      }
      this.socket = socket;
      socket.binaryType = 'arraybuffer';             // fast packets
      const timer = setTimeout(() => this.#drop(socket, netError('timeout', 'The server did not answer.')), ANSWER_WAIT);
      this.welcome = { resolve, reject, timer, sentAt: 0 };
      socket.addEventListener('open', () => {
        if (socket !== this.socket || !this.welcome) return;
        this.welcome.sentAt = now();
        this.#send({ t: 'hello', name, version: 1, tab: TAB, tracks: this.tracks ?? undefined, app: VERSION });
      });
      socket.addEventListener('message', (e) => {
        if (socket !== this.socket) return;
        this.heardAt = now();
        if (typeof e.data === 'string') this.#receive(e.data);
        else this.receiveFast(e.data);
      });
      socket.addEventListener('close', (e) => this.#closed(socket, e));
    });
    return this.connecting;
  }

  /** The server's clock now, in ms (as Date.now() on the server): go's startAt is on it. */
  serverNow() {
    return now() + this.offset;
  }

  /** Calls fn(data) on each event of this type (see the top); returns a function that stops it. */
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  /** A new room with this player as its host: resolves with the room. room (may be left out):
   * { name (1-24 characters; none: "<name>'s Race"), public (true: in the room list; false: joined
   * by its code only) }. The server stops sending the room list. */
  create(name, choice, room) {
    const before = this.room?.code;
    return this.#request({ t: 'create', name, choice, room }, (state) => state?.code !== before);
  }

  /** Joins the room with this code: resolves with the room, or rejects with the server's error
   * (error.code 'not-found', 'full', 'started' or 'bad-name'). If another player has the driver
   * of `choice`, the server gives this player the first free one: the room shows which. */
  join(code, name, choice) {
    const wanted = String(code ?? '').trim().toUpperCase();
    return this.#request({ t: 'join', code: wanted, name, choice }, (room) => room?.code === wanted);
  }

  /** The room list: on, the server sends it at once ('rooms', and net.rooms) and again on every
   * change (at most every half second) until it is turned off, or this player opens or joins a
   * room (turn it on again when back at the list). */
  watchRooms(on = true) {
    return this.#send({ t: 'rooms', watch: Boolean(on) });
  }

  /** Leaves the room, back to the menus (the connection stays open). */
  leave() {
    if (this.resuming) {             // left while the connection was coming back: no need any more
      this.#reset(netError('closed', 'Left the room.'));
      return true;
    }
    this.room = null;
    this.race = null;
    return this.#send({ t: 'leave' });
  }

  /** The host's: takes a player out of the room (its lobby); the room comes back without it. */
  kick(id) {
    return this.#send({ t: 'kick', id });
  }

  /** { car, driver, paint }: the room comes back with it (any driver, even one another player has). */
  choose(choice) {
    return this.#send({ t: 'choose', choice });
  }

  ready(ready) {
    return this.#send({ t: 'ready', ready: Boolean(ready) });
  }

  /** The host's: the track's id, e.g. 'VillageA'. */
  setTrack(id) {
    return this.#send({ t: 'track', track: id });
  }

  /** The host's: fill the race up with AI racers (6 cars in all) or not. */
  setAi(ai) {
    return this.#send({ t: 'settings', ai: Boolean(ai) });
  }

  /** The host's: a Single Race ('race') or a championship ('cup'), and which cup (a cups.json id,
   * e.g. 'ChampF'), e.g. setMode('cup', 'ChampF') or setMode(undefined, 'ChampB'). */
  setMode(mode, cup) {
    const msg = { t: 'settings' };
    if (mode !== undefined) msg.mode = mode;
    if (cup !== undefined) msg.cup = cup;
    return this.#send(msg);
  }

  /** A cup: done with the race's standings; its next race starts once every player is. */
  next() {
    return this.#send({ t: 'next' });
  }

  /** The host's: the room's name (empty: "<host>'s Race") and/or whether it is public, e.g.
   * setRoom({ public: false }). */
  setRoom(room = {}) {
    const msg = { t: 'settings' };
    if (room.name !== undefined) msg.name = String(room.name);
    if (room.public !== undefined) msg.public = Boolean(room.public);
    return this.#send(msg);
  }

  /** The host's, once every other player is ready: 'race' comes to all. */
  start() {
    return this.#send({ t: 'start' });
  }

  /** After the results (the server has the room back in its lobby already: nothing happens). */
  back() {
    return this.#send({ t: 'back' });
  }

  /** The race has loaded here: 'go' comes once every browser has (or after 45 s). */
  loaded() {
    return this.#send({ t: 'loaded' });
  }

  /** This browser's cars now, for the others (at most 30 a second: sooner ones are skipped and
   * false returned). The server keeps each entry's s (a { id, s, ... } entry) for the results. */
  sendState(time, cars) {
    const t = now();
    this.tokens = Math.min(STATE_BURST, this.tokens + (t - this.tokensAt) * STATE_RATE / 1000);
    this.tokensAt = t;
    if (this.tokens < 1 || !this.#send({ t: 'state', time, cars })) return false;
    this.tokens -= 1;
    return true;
  }

  /** Something that happened in the race, for the others: { e: 'finish' | ..., ... }. The server
   * records { e: 'finish', car, time } (time: s after "Go!!") for the results. */
  sendEvent(e) {
    return this.#send({ ...e, t: 'event' });
  }

  /** The fast lane: data (an ArrayBuffer or a typed array / DataView over one: 1 to 1200 bytes) to
   * the room's other players, best effort: it may come late, out of order or not at all, and never
   * holds up what comes after it. The server passes it on in a race (as states); the others get
   * 'fast' { from, data }. It goes on this tab's WebRTC data channel while that is up (fastKind
   * 'webrtc'), else on the WebSocket ('ws'). Over the server's budget (200 packets, 64 KB a second
   * on average): dropped there, so send this browser's cars in one packet a tick. Returns false if
   * it couldn't go (not connected, not in a room, too big, or the WebSocket is behind). */
  sendFast(data) {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data)
      : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
    if (!bytes?.length || bytes.length > FAST_MAX || !this.room) return false;
    const frame = new Uint8Array(bytes.length + 1);
    frame[0] = FAST;
    frame.set(bytes, 1);
    if (this.rtc?.send(frame)) return true;
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN || !this.connected || socket.bufferedAmount > FAST_BEHIND) return false;
    socket.send(frame);
    return true;
  }

  /** A fast packet from the server (off the WebSocket or the data channel): 'fast' { from, data }. */
  receiveFast(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 3 || !this.room) return;
    const bytes = new Uint8Array(buffer);
    const n = bytes[1];
    if (bytes[0] !== FAST || buffer.byteLength < 2 + n + 1) return;
    const from = String.fromCharCode(...bytes.subarray(2, 2 + n));
    this.#emit('fast', { from, data: buffer.slice(2 + n) });
  }

  /** Closes the connection. (No 'close' event: that is for a connection that drops.) */
  close() {
    const socket = this.socket;
    if (!socket) return;
    this.#reset(netError('closed', 'The connection was closed.'));
    try {
      socket.close(1000);
    } catch { /* closing already */ }
  }

  #send(msg) {
    if (this.resuming && msg.t !== 'hello') {
      if (!KEEP_WHILE_AWAY.has(msg.t) || this.outbox.length >= OUTBOX_MAX) return false;
      this.outbox.push(msg);
      return true;
    }
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    const text = JSON.stringify(msg);
    if (text.length > MAX_MESSAGE) {
      console.warn(`net: a ${msg.t} message of ${text.length} characters is over the server's 32 KB: not sent`);
      return false;
    }
    this.socket.send(text);
    return true;
  }

  #request(msg, matches) {
    if (!this.connected) return Promise.reject(netError('closed', 'Not connected to the server.'));
    return new Promise((resolve, reject) => {
      const request = { matches, resolve, reject };
      request.timer = setTimeout(() => {
        const i = this.pending.indexOf(request);
        if (i >= 0) this.pending.splice(i, 1);
        reject(netError('timeout', 'The server did not answer.'));
      }, ANSWER_WAIT);
      this.pending.push(request);
      this.#send(msg);
    });
  }

  #receive(text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    // after leave(), what the room sent before the server knew is dropped
    if (ROOM_MESSAGES.has(msg?.t) && !this.room && !this.pending.length) return;
    switch (msg?.t) {
      case 'welcome':
        this.#welcomed(msg);
        break;
      case 'pong':
        if (Number.isFinite(msg.c) && Number.isFinite(msg.s)) this.#sample(msg.c, msg.s, now());
        break;
      case 'rooms':
        this.rooms = Array.isArray(msg.rooms) ? msg.rooms : [];
        this.#emit('rooms', this.rooms);
        break;
      case 'room':
        if (msg.room?.code !== this.room?.code) this.race = null;   // another room: not its race
        this.room = msg.room;
        if (this.room) this.rtc.start();                     // the fast lane's WebRTC way
        this.#emit('room', msg.room);
        this.#answer(msg.room);
        break;
      case 'race':
        this.race = msg.race;
        this.#emit('race', msg.race);
        break;
      case 'results':
        if (this.race) {                                      // kept for a race still loading here
          this.race.results = msg.results;
          this.race.champ = msg.champ ?? null;                // a cup's standings and next race
        }
        this.#emit('results', msg.results);
        break;
      case 'error':
        if (!this.#refused(msg)) this.#emit('error', msg);
        break;
      case 'go':
        if (this.race) this.race.startAt = msg.startAt;       // kept for a race still loading here
        this.#emit(msg.t, msg);
        break;
      case 'dnf':
        if (this.race) this.race.dnfAt = msg.at;              // kept for a race still loading here
        this.#emit(msg.t, msg);
        break;
      case 'state':
      case 'event':
      case 'host':
      case 'left':
        this.#emit(msg.t, msg);
        break;
      case 'rtc':
        this.rtc.signal(msg);
        break;
      case 'kicked':                                         // out of the room (the server has it so)
        this.room = null;
        this.race = null;
        this.#emit('kicked', msg);
        break;
    }
  }

  #welcomed(msg) {
    if (this.resuming) return this.#resumed(msg);
    const welcome = this.welcome;
    if (!welcome) return;
    this.welcome = null;
    clearTimeout(welcome.timer);
    this.id = msg.id;
    this.token = typeof msg.token === 'string' ? msg.token : null;
    this.connected = true;
    if (Number.isFinite(msg.time) && welcome.sentAt) this.#sample(welcome.sentAt, msg.time, now());
    this.#ping(QUICK_PINGS);
    welcome.resolve(this.id);
  }

  #ping(quick) {
    if (!this.connected) return;
    if (this.silentAfter && this.#silent()) return;
    this.#send({ t: 'ping', c: now() });
    const wait = quick > 0 ? 250 : PING_EVERY;
    this.pingDue = now() + wait;
    this.pinger = setTimeout(() => this.#ping(quick - 1), wait);
  }

  /** silentAfter: nothing heard from the server for that long (its pongs neither) while this page
   * kept time (a check that came late is this page's stall: what arrived meanwhile may be unread):
   * the connection counts as dropped, as if it had closed. True if so. */
  #silent() {
    const t = now();
    if (t - this.pingDue > LATE_CHECK || t - this.heardAt <= this.silentAfter) return false;
    const socket = this.socket;
    this.socket = null;                              // (whatever it does now is an old connection's)
    try {
      socket?.close();
    } catch { /* closing */ }
    if (this.room && this.token) {
      this.#resume();
    } else {
      this.#reset(netError('closed', 'The server stopped answering.'));
      this.#emit('close', { code: 1006, reason: 'silent' });
    }
    return true;
  }

  /** A ping's answer: sent and received on the page's clock, server on the server's. */
  #sample(sent, server, received) {
    this.offsets.push(server - (sent + received) / 2);
    this.trips.push(received - sent);
    if (this.offsets.length > SAMPLES) {
      this.offsets.shift();
      this.trips.shift();
    }
    this.offset = median(this.offsets);
    this.latency = median(this.trips);
  }

  /** A room answering a create or join. */
  #answer(room) {
    const i = this.pending.findIndex((request) => request.matches(room));
    if (i < 0) return;
    const [request] = this.pending.splice(i, 1);
    clearTimeout(request.timer);
    request.resolve(room);
  }

  /** An error refusing a create or join: that request fails with it. */
  #refused(msg) {
    if (!REQUEST_ERRORS.has(msg.code) || !this.pending.length) return false;
    const request = this.pending.shift();
    clearTimeout(request.timer);
    request.reject(netError(msg.code, msg.message));
    return true;
  }

  #emit(type, data) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) {
      try {
        fn(data);
      } catch (error) {
        console.error(`net: a '${type}' handler failed:`, error);
      }
    }
  }

  #closed(socket, e) {
    if (socket !== this.socket) return;          // closed on purpose (close()), or an older connection
    if (this.resuming) return this.#retry();     // a try to come back failed: the next
    const wasConnected = this.connected;
    if (wasConnected && this.room && this.token && e.reason !== HOST_LEFT) return this.#resume();
    this.#reset(netError('closed', 'The connection to the server was lost.'));
    if (wasConnected) this.#emit('close', { code: e.code, reason: e.reason });
  }

  // ---- coming back after a drop (in a room) ----------------------------------------------------

  /** The connection dropped in a room: the page keeps the room and the race, and tries a new
   * connection for RESUME_FOR, saying hello with resume (its id, token and what it has of the
   * race) so the server gives it its seat back. */
  #resume() {
    clearTimeout(this.pinger);
    // (the WebRTC lane stays: it is UDP to the server, often still up, and the server keeps it with
    // the seat, so the cars go on flowing while the WebSocket comes back)
    this.socket = null;
    this.connected = false;
    this.resuming = { since: now(), tries: 0, timer: 0, answer: 0 };
    for (const request of this.pending.splice(0)) {
      clearTimeout(request.timer);
      request.reject(netError('closed', 'The connection to the server was lost.'));
    }
    this.#emit('reconnecting', {});
    this.#tryAgain();
  }

  #tryAgain() {
    const resuming = this.resuming;
    if (!resuming) return;
    if (now() - resuming.since > RESUME_FOR) return this.#giveUp();
    let socket;
    try {
      socket = new WebSocket(this.url ?? serverUrl());
    } catch {
      return this.#retry();
    }
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    resuming.answer = setTimeout(() => {
      if (this.socket !== socket) return;
      this.socket = null;                            // (its close, if it comes, is an older connection's)
      try { socket.close(); } catch { /* closing */ }
      this.#retry();
    }, RESUME_ANSWER);
    socket.addEventListener('open', () => {
      if (socket !== this.socket) return;
      const race = this.race;
      this.#send({
        t: 'hello', name: this.name, version: 1, tab: TAB, tracks: this.tracks ?? undefined, app: VERSION,
        resume: {
          id: this.id, token: this.token, code: this.room?.code ?? null, race: race?.n ?? null,
          go: race?.startAt != null, dnf: race?.dnfAt != null, results: Boolean(race?.results),
        },
      });
    });
    socket.addEventListener('message', (e) => {
      if (socket !== this.socket) return;
      this.heardAt = now();
      if (typeof e.data === 'string') this.#receive(e.data);
      else this.receiveFast(e.data);
    });
    socket.addEventListener('close', (e) => this.#closed(socket, e));
  }

  /** The next try, after a short wait (longer as tries fail). */
  #retry() {
    const resuming = this.resuming;
    if (!resuming) return;
    clearTimeout(resuming.answer);
    this.socket = null;
    const wait = RESUME_TRIES[Math.min(++resuming.tries, RESUME_TRIES.length - 1)];
    resuming.timer = setTimeout(() => this.#tryAgain(), wait);
  }

  /** The server's welcome to a try: back in the seat (resumed), or the seat is gone. */
  #resumed(msg) {
    clearTimeout(this.resuming.answer);
    if (msg.resumed !== true) {
      const socket = this.socket;
      this.socket = null;
      try { socket?.close(1000); } catch { /* closing */ }
      return this.#giveUp();
    }
    this.resuming = null;
    this.id = msg.id;
    this.token = typeof msg.token === 'string' ? msg.token : this.token;
    this.connected = true;
    this.#ping(QUICK_PINGS);
    if (this.room) this.rtc.start();
    for (const kept of this.outbox.splice(0)) this.#send(kept);
    this.#emit('resumed', {});
  }

  /** No way back: the connection is lost ('close'). */
  #giveUp() {
    this.#reset(netError('closed', 'The connection to the server was lost.'));
    this.#emit('close', { code: 1006, reason: 'could not come back' });
  }

  /** Gives up on a connection that isn't getting through. */
  #drop(socket, error) {
    if (socket !== this.socket) return;
    this.#reset(error);
    try {
      socket.close();
    } catch { /* closing already */ }
  }

  /** Not connected any more: whatever was waiting for the server fails with `error`. */
  #reset(error) {
    clearTimeout(this.pinger);
    if (this.resuming) {
      clearTimeout(this.resuming.timer);
      clearTimeout(this.resuming.answer);
      this.resuming = null;
    }
    this.outbox = [];
    this.rtc.stop();
    this.socket = null;
    this.connected = false;
    this.connecting = null;
    this.room = null;
    this.rooms = null;
    this.race = null;
    this.offsets = [];
    this.trips = [];
    if (this.welcome) {
      clearTimeout(this.welcome.timer);
      this.welcome.reject(error);
      this.welcome = null;
    }
    for (const request of this.pending.splice(0)) {
      clearTimeout(request.timer);
      request.reject(error);
    }
  }
}
