// The fast lane's WebRTC way (net/client.js's sendFast and 'fast'; server/fast-lane.js is the
// server's side). Once in a room, the page opens a WebRTC connection to the game's server (not to
// the other players: one connection however many there are) with one data channel, 'fast',
// unordered and never resent: like UDP, a lost packet stays lost and those after it come on time,
// where the WebSocket (TCP) holds everything back until the lost one is sent again.
//
// The page offers on its WebSocket (rtc { sdp }), the server answers with its addresses; no STUN or
// TURN server is needed, the game's server has a public address. Every half second the page pings
// on the channel (PING, whether it hears the server, the time) and the server answers (PONG): while
// answers come the lane is live and the fast packets go this way both ways (fastKind 'webrtc').
// With no answer for SUSPECT ms they go both ways (the channel and the WebSocket: a packet may then
// come twice), and after LIVE_FOR ms (UDP blocked, a network change) the WebSocket alone carries
// them ('ws'); the channel takes over again as soon as answers come back. A channel that doesn't
// open (OPEN_WAIT) or stays quiet (DEAD_AFTER) is closed and another tried later (RETRY), as long as
// the page is connected and in a room. A server without WebRTC says so (rtc { off: 'off' }): not
// tried again on that connection.
// Turned off on this page by ?rtc=0 in its address, or localStorage bbr.net.rtc = 'off' (the
// WebSocket carries everything, as on a browser without WebRTC).

const FAST = 1;                      // a fast packet (the server's: FAST, sender id's length, id, data)
const PING = 2;                      // page -> server: PING, hears (0 / 1), the page's time (float64)
const PONG = 3;                      // server -> page: PONG, the ping's time
const PING_EVERY = 500;              // ms
const SUSPECT = 700;                 // ms without an answer: the WebSocket carries them too,
const LIVE_FOR = 2000;               // and after this long alone
const OPEN_WAIT = 10000;             // ms for a new connection to answer a ping
const DEAD_AFTER = 10000;            // ms without an answer: the connection is given up
const RETRY = [3000, 10000, 30000];  // ms before each new try, then the last again
const BEHIND = 16 * 1024;            // bytes queued on the channel: the WebSocket takes the packet
const SAMPLES = 8;                   // the round trip: the median of the last 8

/** The page's clock in ms. */
const now = () => performance.now();

/** WebRTC turned off on this page: ?rtc=0 in its address, or bbr.net.rtc 'off' kept. */
function turnedOff() {
  try {
    const flag = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('rtc'))
      || globalThis.localStorage?.getItem('bbr.net.rtc') || '';
    return /^(0|off|false|no)$/i.test(flag);
  } catch {
    return false;
  }
}

export class RtcLane {
  /** send(msg): a message on the WebSocket; deliver(buffer): a fast packet that came in;
   * ready(): whether the page is connected and in a room (when to try). */
  constructor({ send, deliver, ready }) {
    this.sendMessage = send;
    this.deliver = deliver;
    this.ready = ready;
    this.supported = typeof RTCPeerConnection === 'function' && !turnedOff();
    this.pc = null;
    this.dc = null;
    this.off = null;                 // the server's word against WebRTC ('off', 'busy', 'bad')
    this.startedAt = 0;              // when this connection was offered
    this.heardAt = -Infinity;        // the server's last packet on the channel
    this.heardOnce = false;          // this connection has answered
    this.wasLive = false;
    this.latency = null;             // ms: the round trip on the channel (median), null before one
    this.trips = [];
    this.tries = 0;                  // connections tried since the last that worked
    this.timer = 0;                  // the next try
    this.pinger = 0;
    this.blockedUntil = 0;           // tests: the channel's packets are lost (as if UDP were blocked) till then
    this.stats = { tries: 0, opened: 0, given: 0, down: 0, up: 0, lastProblem: null };
  }

  /** Whether the fast packets go this way now (the channel answers). */
  get live() {
    return this.dc?.readyState === 'open' && now() - this.heardAt < LIVE_FOR;
  }

  /** In a room: opens the connection (if this page and the server can, and it isn't open). */
  start() {
    if (!this.supported || this.pc || this.timer || this.off === 'off') return;
    this.#open();
  }

  /** The WebSocket closed: no more tries on it (a new connection starts afresh). */
  stop() {
    this.#close();
    clearTimeout(this.timer);
    this.timer = 0;
    this.tries = 0;
    this.off = null;
  }

  /** rtc from the server: its answer, or no WebRTC. */
  signal(msg) {
    if (typeof msg.off === 'string') {
      this.off = msg.off;
      this.stats.lastProblem = `server: ${msg.off}`;
      this.#close();
      if (msg.off !== 'off') this.#retry();
      return;
    }
    const pc = this.pc;
    if (typeof msg.sdp !== 'string' || !pc || pc.signalingState !== 'have-local-offer') return;
    pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp }).catch((error) => {
      if (this.pc === pc) this.#giveUp(`answer: ${error.message}`);
    });
  }

  /** A fast packet (FAST, data) on the channel: false if the WebSocket must carry it (the lane
   * isn't live, or hasn't answered for SUSPECT ms: then it goes both ways). */
  send(frame) {
    if (!this.live || this.dc.bufferedAmount > BEHIND) return false;
    try {
      if (now() >= this.blockedUntil) this.dc.send(frame);
    } catch {
      return false;
    }
    return now() - this.heardAt < SUSPECT;
  }

  #open() {
    this.timer = 0;
    if (!this.ready()) return;                       // tried again on entering a room
    let pc;
    let dc;
    try {
      pc = new RTCPeerConnection({ iceServers: [] });
      dc = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
    } catch (error) {
      this.supported = false;                        // (WebRTC switched off in this browser)
      this.stats.lastProblem = error.message;
      return;
    }
    this.stats.tries++;
    this.pc = pc;
    this.dc = dc;
    this.startedAt = now();
    this.heardAt = -Infinity;
    this.heardOnce = false;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      if (this.dc !== dc) return;
      this.stats.opened++;
      this.#ping();
    };
    dc.onmessage = (e) => {
      if (this.dc === dc) this.#received(e.data);
    };
    dc.onclose = () => {
      if (this.dc === dc) this.#giveUp('closed');
    };
    pc.onconnectionstatechange = () => {
      if (this.pc === pc && pc.connectionState === 'failed') this.#giveUp('failed');
    };
    this.pinger = setInterval(() => this.#ping(), PING_EVERY);
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .then(() => {
        if (this.pc === pc && !this.sendMessage({ t: 'rtc', sdp: pc.localDescription.sdp })) this.#giveUp('not sent');
      })
      .catch((error) => {
        if (this.pc === pc) this.#giveUp(`offer: ${error.message}`);
      });
  }

  /** Every PING_EVERY: a ping (once the channel is open), and a connection that doesn't work given up. */
  #ping() {
    const t = now();
    const dc = this.dc;
    if (!dc) return;
    if (dc.readyState === 'open' && t >= this.blockedUntil) {
      const ping = new DataView(new ArrayBuffer(10));
      ping.setUint8(0, PING);
      ping.setUint8(1, this.live ? 1 : 0);
      ping.setFloat64(2, t);
      try {
        dc.send(ping.buffer);
      } catch { /* closing */ }
    }
    const live = this.live;
    if (live !== this.wasLive) {
      this.wasLive = live;
      this.stats[live ? 'up' : 'down']++;
    }
    if (!this.heardOnce ? t - this.startedAt > OPEN_WAIT : t - this.heardAt > DEAD_AFTER) {
      this.#giveUp(this.heardOnce ? 'quiet' : 'no answer');
    }
  }

  #received(data) {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || now() < this.blockedUntil) return;
    const kind = new Uint8Array(data, 0, 1)[0];
    this.heardAt = now();
    if (kind === FAST) {
      this.deliver(data);
    } else if (kind === PONG && data.byteLength === 9) {
      const trip = this.heardAt - new DataView(data).getFloat64(1);
      if (!this.heardOnce) {
        this.heardOnce = true;
        this.tries = 0;
        this.off = null;
      }
      if (trip >= 0 && trip < 60000) {
        this.trips.push(trip);
        if (this.trips.length > SAMPLES) this.trips.shift();
        const sorted = [...this.trips].sort((a, b) => a - b);
        this.latency = sorted[sorted.length >> 1];
      }
    }
  }

  /** This connection doesn't work: closed, and another tried later. */
  #giveUp(why) {
    this.stats.given++;
    this.stats.lastProblem = why;
    this.#close();
    this.#retry();
  }

  #retry() {
    if (!this.supported || this.off === 'off' || this.timer) return;
    const wait = RETRY[Math.min(this.tries++, RETRY.length - 1)];
    this.timer = setTimeout(() => this.#open(), wait);
  }

  #close() {
    clearInterval(this.pinger);
    this.pinger = 0;
    const { pc, dc } = this;
    this.pc = this.dc = null;
    this.heardAt = -Infinity;
    if (this.wasLive) {
      this.wasLive = false;
      this.stats.down++;
    }
    try { dc?.close(); } catch { /* closed */ }
    try { pc?.close(); } catch { /* closed */ }
  }
}
