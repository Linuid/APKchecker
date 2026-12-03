// Online multiplayer: the rooms players meet in and the races they run together. Every browser
// tab in an online game keeps one WebSocket open on /net (src/net/client.js is the browser's
// side), and the two talk in JSON text messages { t: type, ... }.
//
// A player enters a name and opens a room: it has a name ("Bob's Race" unless the player gives
// it one) and a four-letter code, and is public (in the room list every player browsing sees) or
// private (joined by its code or the link https://<host>/?room=CODE only). A room has up to 10
// players (cars, drivers and paints may repeat: five may all race as Roxie), and a host: the one who
// opened it, then, when the host leaves, the next player to have joined. The host picks the
// track, names the room, makes it public or private, turns the AI racers on or off and starts
// the race once every other player is ready. A room is open (to join from the list) while it is
// public, in its lobby and not full: a race starting or the tenth player closes it.
// The server deals the grid (AI racers fill it up to 6 cars, driven by the host's browser), waits
// for every browser to load the race (45 s at most) and tells them all when the countdown
// starts, by the server's clock. In the race each browser drives its own car (the host's the AI
// racers too) and sends its cars' state 20 times a second and what happens to them (power-ups,
// hits, the finish); the server passes these on to the others at once, as they came. It keeps
// each car's last distance along the track and every finish. Once the first player is home, the
// others have 20 s to finish (the game's split screen rule): every browser hears when that time is
// up and counts it down on screen, and the cars still racing then are out (DNF). The results come
// 1 s after every player is home or out, or the last player still racing leaves (FINISH_WAIT,
// POST_GAME_DELAY). With the results the room is back in its lobby at once, open again: new players can
// join while the racers still look at their results (their browsers still hear each other's cars
// until they leave the results).
//
// Every page of the game also keeps a small connection of its own (src/net/presence.js: hello with
// presence) for the players-online count: the server counts the pages open (browser tabs, by the
// tab id each connection brings, so a tab in a room isn't counted twice) and tells those
// connections the count as it changes, at most once a second: online { count }.
//
// Championships (v4): the host picks Single Race (one race on the room's track, as above) or
// Championship with one of the game's six split screen cups (assets/ui/cups.json, from ChampDB:
// Sandcrab Sprint ... the Ultimate Cup, all 15 tracks). A cup runs its races one after the other
// with a fixed field: the players who started it and the same AI racers (drivers, cars, paints)
// all cup long. The rules are the game's split screen championship (VuSplitScreenGameMode,
// VuSplitScreenRaceGame; the exe addresses are in S\specs3\cup.md):
// - points by place: ConstantDB PointsTable (25 20 16 13 11 10 9 8 7 6 5 4 3 2 1) for every car
//   over the line; a car out of time (DNF) gets none (0x1401708e0). Online the results come as
//   the game's post-game screens do, a second after the last player is home: AI racers still
//   racing then get the points of the place they are in (in the game they race on behind the
//   results and score as they cross the line).
// - the standings: by points; on equal points the game's frame by frame sort keeps whoever got
//   there first in the last race, else the field's order (AI racers first, then the players).
// - the grid: the AI racers in front, the players behind them (the game's Opponents, then Cars),
//   each group moving one place back every race, the last of it to its front (0x1401b0390).
// What the game (one screen, one championship) doesn't have: a player who leaves takes their car
// and points out of the cup; nobody joins while a cup is on (the room is closed: in its races
// and on its results); the host leaving hands the room and the AI racers to the next player as in
// a race. After each race every player presses Continue on the standings (next); the next race
// starts once all have, or NEXT_WAIT after the results. After the last race the room is back in
// its lobby, open again, the cup still chosen.
//
// Messages from a browser:
//   hello { name, version: 1, tab, presence, tracks, app }   the first: answered with welcome { id, time, token }
//                                      (tab: the page's id; presence: true to hear online { count };
//                                      token: this player's secret for coming back, below; tracks:
//                                      the track ids its game has, since 1.3.1: a game that doesn't
//                                      say has the ones quick_race.json gives no `since`. A room on a
//                                      track a player's game lacks: that player and the host get
//                                      error { code: 'update' }, and the race doesn't start. app: the
//                                      game's version (2.0.0 on; before, 1.3.1 with tracks, else older).
//                                      A game older than ONLINE_MIN_APP (1.3.1; a hello not presence) is out
//                                      of date: error update at once, and on every create or join,
//                                      which it can't (after error full, which ends its request:
//                                      its message box shows the last message); no seat back either)
//   hello { ..., resume: { id, token, code, race, go, dnf, results } }   coming back after the
//                                      connection dropped: within RESUME_WAIT (30 s) the player has
//                                      its seat again (welcome { id: the same, token, resumed: true }),
//                                      its WebRTC lane going on if it stayed up (the cars flow on it
//                                      while the WebSocket comes back),
//                                      then what it missed of its race (race n, go, dnf, results it
//                                      lacks, left); too late or unknown: welcome { ..., resumed: false }.
//                                      Meanwhile its car stays in the race and the room shows it
//                                      connected: false (a leave, or the server hanging up, frees the
//                                      seat at once)
//   ping { c }                         the clock: answered with pong { c, s } (s: the server's ms)
//   rooms { watch }                    the room list: rooms { rooms } at once and on every change
//                                      (at most every 500 ms) until watch is false, or it opens
//                                      or joins a room
//   create { name, choice, room }      a new room (room: { name, public }), this player its host: room
//   join { code, name, choice }        room, or error (not-found, full, started, bad-name); then
//                                      error update if its game lacks the room's track
//   leave                              back to the menus
//   kick { id }                        the host takes a player out of the room (its lobby): the player
//                                      hears kicked { by, room } (2.0.0 on; an older game hears error
//                                      kicked, then is hung up on: it knows no kicked) and can't join
//                                      that room again for KICK_BAN (error kicked; an older game: full)
//   choose { choice }                  { car, driver, paint }: room to all
//   ready { ready }                    room to all
//   track { track }                    the host's (error not-host from the others): room to all
//   settings { ai, name, public, mode, cup }   the host's, any of them: room to all (mode: 'race'
//                                      or 'cup'; cup: a cups.json id, e.g. 'ChampF')
//   start                              the host's, once all are ready (error not-ready): race to all
//                                      (a cup's first race in mode 'cup'; error no-cup without cups)
//   loaded                             the race is loaded in this browser; once all are: go { startAt }
//   state { time, cars }, event { e }  passed on to the others with from: the sender's id
//   back                               nothing now (the room is back in its lobby with the results)
//   next                               a cup: this player is done with the race's standings; the
//                                      next race starts once every player is (or NEXT_WAIT is up)
// And from the server besides those answers: host { id } (the host left: this player took over,
// and its browser now drives the AI racers), left { id } (a player left the race), dnf { at } (the
// first player is home: the server ms the cars still racing are out) and results { results }.
// The room's whole state goes to all its players on every change.
// A cup adds to them: the room's mode, cup and champ ({ cup, name, event, events, waiting,
// nextAt } while one is on: event is the race on or just run, 1 to events; waiting the players
// still to press Continue; nextAt the server ms the next race starts at the latest); the race's
// cup { id, name, event, events }; each results row's points and dnf, and the results' champ
// { id, name, event, events, track, next (the next race's track, null after the last), final,
// standings: [{ id, name, ai, choice, points, gained }] best first, nextAt }. The room is in
// phase 'results' between a cup's races (closed), in its lobby again with the last race's results.
//
// The fast lane (v5): what is worth nothing late (the cars' states, 30 a second) goes best effort,
// so a lost packet doesn't hold up the ones after it as it does on the WebSocket (TCP resends it
// first). A browser sends a fast packet as a binary message: the byte FAST (1), then its data (1 to
// 1200 bytes, opaque to the server). The server passes it on to the room's other players as it
// passes states on (in the race; after it, to the other racers only; not while a new race loads
// and the sender hasn't loaded it), as: FAST, the sender id's length (1 byte), the sender id
// (ASCII), the data. The server stamps the id: a browser can't pass for another. Fast packets go
// over the browser's WebRTC data channel to this server when it has one up (unordered, never
// resent: server/fast-lane.js, set up with rtc messages), else over its WebSocket as binary
// messages (the fallback, always there); each browser's way is its own (net.fastKind 'webrtc' or
// 'ws'), so a packet may come in on one and go out on the other.
//   rtc { sdp }                           browser -> server, in a room: its WebRTC offer (a data
//                                         channel 'fast'; its candidates aren't needed or taken)
//   rtc { sdp } / rtc { off }             server -> browser: the answer (the server's addresses in
//                                         it), or no WebRTC from this server ('off': not here;
//                                         'busy': too many; 'bad': refused): the WebSocket it is
// Fast packets have a budget of their own (they don't count in the 60 messages a second): 200 a
// second and 64 KB a second on average per browser (FAST_RATE, FAST_BYTES, with a burst): the
// packets over it are dropped; a browser sending over 1000 a second (over 5 s) is disconnected.
// Bigger packets, other binary messages and binary before hello are dropped. A browser whose
// WebSocket is FAST_BEHIND (32 KB) behind skips fast packets there till it catches up.
//
// Tests (v5, netcode): with NET_EMU set the server holds every connection's messages back as a slow
// or lossy network would (server/net-emulation.js: latency, jitter, loss with TCP's stalls); with
// NET_EMU_CONTROL=1 a browser may set its own: emu { latency, jitter, loss, rto } -> emu { link }.
//
// Workers (several processes: server.js ONLINE_WORKERS, server/workers.js): one Node process runs
// its JavaScript on one processor core, so a busy server runs this on several, each an Online of
// its own (server/online-worker.js) with its own rooms; server.js hands each new connection to one
// of them in turn. A room's code says which worker has it (its first letter: CODE_LETTERS index
// modulo the number of workers) and player ids stay unique (p<n * workers + worker>). A browser
// joining a room another worker has goes over to that worker, connection and all: its socket (the
// same TCP connection, mid-WebSocket) and what it said since are handed over (#moveTo, #hand,
// #adopt), so the browser notices nothing (its WebRTC lane, which this worker closes, is opened
// again with the new one by itself). The workers tell each other their public rooms (the room list
// shows them all) and their pages (the players-online count counts each tab once).
//
// Nothing a browser sends is trusted: every field is checked, messages over 32 KB are dropped, and
// a browser sending more than 60 messages a second (on average over 5 s) is disconnected. A
// finish or a distance only counts from the browser that drives that car. The race itself runs
// in the browsers: the server never looks into states and events beyond that.
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { FastLanes } from './fast-lane.js';
import { holdReads } from './hand-over.js';
import { emulationFromEnv, lagWatch, Link, parse as parseLink } from './net-emulation.js';

const MAX_PLAYERS = 10;              // a room's players (any driver, shared or not)
const AI_FILL = 6;                   // with AI racers on, a race is filled up to this many cars
const LAPS = 2;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // room codes are 4 of these (no I or O: 1 and 0)
const CODE = /^[A-HJ-NP-Z]{4}$/;
const NAME_LENGTH = 16;              // characters
const ROOM_NAME_LENGTH = 24;         // characters
const LIST_MAX = 50;                 // rooms in the room list at most
const LIST_EVERY = 500;              // ms: a browser watching the list gets it at most this often
const ONLINE_EVERY = 1000;           // ms: the players-online count goes out at most this often
const TAB_ID = /^[A-Za-z0-9_-]{8,40}$/;
const GO_DELAY = 1500;               // ms from the last browser loaded to the start of the countdown
// how long the slowest browsers are waited for (the tests shorten these)
const LOAD_WAIT = Number(process.env.ONLINE_LOAD_WAIT_MS) || 45000;       // to load the race
// once half the players' browsers have loaded the race, the others are waited for this long at
// most: then the race starts, and they join it as they load (a slow phone holds nobody up)
const LATE_WAIT = Number(process.env.ONLINE_LATE_WAIT_MS) || 8000;
// The end of a race, as the game's split screen races end (VuSplitScreenRaceGame, exe 0x1401706b0):
// once the first player is home the others have the event's TimeLimit (ChampDB: 20 s) to finish,
// counting down on their screens, or they are out (DNF); the results come SplitScreenPostGameDelay
// (ConstantDB Game: 1 s) after the last player is home or out.
const FINISH_WAIT = Number(process.env.ONLINE_FINISH_WAIT_MS) || 20000;   // after the first player's finish
const POST_GAME_DELAY = 1000;
// A cup: after a race's results its players look at them and the standings, and press Continue;
// the next race starts once all have, or this long after the results (nobody waits for one away)
const NEXT_WAIT = Number(process.env.ONLINE_NEXT_WAIT_MS) || 30000;
// the points by place (ConstantDB PointsTable), should cups.json not bring them
const POINTS = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

// What a browser may send, and how far behind it may fall.
const MAX_MESSAGE = 32 * 1024;       // bytes: a bigger message is dropped,
const MAX_FRAME = 64 * 1024;         // and a much bigger one closes the connection
const RATE = 60;                     // messages a second on average,
const RATE_SECONDS = 5;              // over this many seconds, or the browser is disconnected
const HELLO_WAIT = 10000;            // ms for a new connection to say hello
const OUTDATED_AFTER = 300;          // ms after its welcome an out-of-date game hears so (its page listens by then)
const MIN_APP = process.env.ONLINE_MIN_APP || '1.3.1';   // the oldest game version let online
const KICK_BAN = 60000;              // ms a player the host took out can't join that room again
const KICK_HANG_UP = 2500;           // ms an older game, taken out, has to read why before it is hung up on
const VERSION_TEXT = /^\d{1,3}(\.\d{1,3}){0,3}$/;
const HEARTBEAT = 10000;             // ms between the server's pings; no answer by the next one: gone
const MAX_CONNECTIONS = 1000;        // on the server,
const MAX_PER_ADDRESS = 50;          // and from one address (a school, or a mobile network's shared one)
const BEHIND = 256 * 1024;           // bytes still to send to a browser: it skips states till it catches up,
const STUCK = 4 * 1024 * 1024;       // and is disconnected past this
// The fast lane (v5, see the top): its packets and their budget
const FAST = 1;                      // the first byte of a fast packet (other binary messages: dropped)
const FAST_MAX = 1200;               // bytes of data at most (fits one UDP datagram on any network)
const FAST_RATE = 200;               // packets a second on average (a browser's cars go 30 a second),
const FAST_BURST = 50;               // and this many more at once;
const FAST_BYTES = 64 * 1024;        // bytes a second on average (10 cars 30 times a second: ~12 KB),
const FAST_BURST_BYTES = 32 * 1024;  // and this many more at once: over either, packets are dropped
const FAST_FLOOD = 1000;             // packets a second (on average over RATE_SECONDS): disconnected
const FAST_BEHIND = 32 * 1024;       // bytes still to send on a browser's WebSocket: it skips fast packets
const REPORT_EVERY = 250;            // ms: a worker tells the others its public rooms at most this often
const MOVE_WAIT = 3000;              // ms for a moving browser's connection to be ready to hand over
const RESUME_WAIT = 30000;           // ms a player whose connection dropped keeps its seat (and car)
const GET_INFO = 0;                  // ws's Receiver between two frames (its _state)

// The console: at most 40 lines every 10 s, so a flood of bad messages can't fill the logs.
let logSince = 0;
let logLines = 0;
let logHidden = 0;
function logLine(print, args) {
  const now = Date.now();
  if (now - logSince >= 10000) {
    if (logHidden) console.log(`online: (${logHidden} more lines not shown)`);
    logSince = now;
    logLines = logHidden = 0;
  }
  if (++logLines > 40) logHidden++;
  else print(LOG_AS, ...args);
}
const LOG_AS = process.env.ONLINE_WORKER ? `online[${process.env.ONLINE_WORKER}]:` : 'online:';
const log = (...args) => logLine(console.log, args);
const logError = (...args) => logLine(console.error, args);

/** fn, but an error in it is logged instead of stopping the server. */
/** The game version a hello comes from: its app (2.0.0 on); before that, 1.3.1 if it says its
 * tracks, else older. */
function appOf(msg) {
  if (typeof msg.app === 'string' && VERSION_TEXT.test(msg.app)) return msg.app;
  return Array.isArray(msg.tracks) ? '1.3.1' : '1.3';
}

/** Whether version a ('1.3.1') is b ('1.3') or newer: number by number. */
function atLeast(a, b) {
  const x = String(a ?? '0').split('.').map(Number);
  const y = String(b ?? '0').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0;
  }
  return true;
}

function safely(what, fn) {
  return (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      logError(`${what}:`, error);
    }
  };
}

/** The first `length` characters of a text (whole characters: never half an emoji). */
const cut = (text, length) => Array.from(text).slice(0, length).join('');

/** A name as the others see it: spaces trimmed and single, no control or formatting characters,
 * at most `length` characters. null if nothing is left. */
function cleanText(value, length) {
  if (typeof value !== 'string') return null;
  const text = value.slice(0, 256)
    .replace(/\s/gu, ' ')                        // tabs, line breaks and other spaces: a space
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, '')        // control and formatting characters, broken halves
    .replace(/ {2,}/g, ' ')
    .trim();
  return cut(text, length).trim() || null;
}

/** A player's name: at most 16 characters. */
const cleanName = (value) => cleanText(value, NAME_LENGTH);

/** A room's name when its player gives none: "Bob's Race" (the player's name shortened to fit). */
const roomNameOf = (player) => `${cut(player, ROOM_NAME_LENGTH - 7).trimEnd()}'s Race`;

/** The name, or with " 2", " 3"... if a player in the room has it already (in any case); the
 * name is shortened to leave room for the number. */
function uniqueName(room, name) {
  const taken = new Set(room.players.map((player) => player.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const wanted = n === 1 ? name : `${cut(name, NAME_LENGTH - String(n).length - 1).trimEnd()} ${n}`;
    if (!taken.has(wanted.toLowerCase())) return wanted;
  }
}

/** The list in a random order. */
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Whether an address is this computer or its local network (where a proxy would be). */
function isLocal(ip) {
  const v4 = ip.replace(/^::ffff:/i, '');
  return v4 === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v4) || /^f[cd]/i.test(ip);
}

/** Where a connection comes from: the browser's address, also behind a proxy on this computer or
 * its network (Nginx Proxy Manager passes the browser's on in X-Real-IP and X-Forwarded-For;
 * Cloudflare, if it is in front, in CF-Connecting-IP). */
function addressOf(req) {
  const peer = req.socket.remoteAddress ?? '';
  if (!isLocal(peer)) return peer;
  const h = req.headers;
  const forwarded = h['cf-connecting-ip'] ?? h['x-real-ip'] ?? h['x-forwarded-for']?.split(',').pop();
  return (typeof forwarded === 'string' && forwarded.trim().slice(0, 64)) || peer;
}

/** A browser tab's connection, and its player while it is in a room. */
class Client {
  constructor(id, ws, address) {
    this.id = id;                    // the player's id, e.g. 'p7' (new for every connection)
    this.ws = ws;
    this.address = address;
    this.said = false;               // it has said hello
    this.helloName = null;           // the name it said hello with
    this.tracks = null;              // the tracks its game has (hello tracks); null: an older game's
    this.outdated = false;           // its game is older than MIN_APP: it can't open or join a room
    this.app = null;                 // its game's version (appOf its hello)
    this.tab = null;                 // the page it belongs to (counted once however many it has)
    this.presence = false;           // it hears the players-online count
    this.alive = true;               // it has answered the last heartbeat (or sent something)
    this.gone = false;               // disconnected: whatever else it sends is ignored
    this.room = null;
    this.name = '';                  // its name in the room (" 2" added if taken)
    this.choice = null;              // { car, driver, paint }: garage.json ids
    this.ready = false;
    this.counts = new Array(RATE_SECONDS).fill(0);   // its messages in each of the last seconds
    this.second = 0;
    this.ignored = 0;                // its messages dropped (the first few are logged)
    this.listVersion = -1;           // the room list it has (the list's version)
    this.listSentAt = 0;             // when it got it
    this.setId(id);
    this.token = null;               // its secret for coming back on a new connection (resume)
    this.away = null;                // its connection dropped: the timer that gives its seat up
    this.fastPackets = FAST_BURST;   // the fast lane's budget now (packets, bytes) and when it was
    this.fastBytes = FAST_BURST_BYTES;
    this.fastAt = Date.now();
    this.fastSince = this.fastAt;    // its fast packets since then (the flood check)
    this.fastCount = 0;
    this.fastDropped = 0;            // over the budget (the first is logged)
    this.rtc = null;                 // its WebRTC data channel to this server (server/fast-lane.js), if any
    this.helloTimer = null;          // it must say hello by then
    this.moving = null;              // going to another worker: { to, pending: what it said since, since }
  }

  /** Its player id, and what carries it on what is passed on (a player coming back takes its id
   * back on its new connection). */
  setId(id) {
    this.id = id;
    this.from = Buffer.from(`,"from":"${id}"}`);     // what ends its states and events passed on
    this.fastFrom = Buffer.from([FAST, id.length, ...Buffer.from(id)]);   // what starts its fast packets passed on
  }
}

/** A room: its players (in the order they joined), its settings and its race (the one on, or the
 * last one until the next starts). */
class Room {
  constructor(code, host, track, max) {
    this.code = code;
    this.name = '';
    this.public = true;              // in the room list (else joined by its code only)
    this.created = Date.now();
    this.max = max;                  // players at most
    this.host = host;                // the host's player id
    this.phase = 'lobby';            // 'lobby' | 'loading' | 'racing' | 'results' (between a cup's races)
    this.track = track;
    this.ai = true;                  // fill the races up with AI racers
    this.mode = 'race';              // 'race': one race on the track; 'cup': a championship
    this.cup = null;                 // the cup chosen (a cups.json id)
    this.champ = null;               // the championship on (Champ), or null
    this.players = [];               // Clients, in the order they joined
    this.race = null;                // the race message's race: the race on, or the last one
    this.cars = new Map();           // the race's cars (grid entries) by id
    this.loaded = new Set();         // players whose browser has loaded the race
    this.finishes = new Map();       // car id -> { time, order }: the finishes so far
    this.distance = new Map();       // car id -> its s (distance along the track) in the last state
    this.playerFinished = false;     // a player's car has finished: the others have FINISH_WAIT
    this.dnfAt = null;               // server ms: then the cars still racing are out (DNF)
    this.allHome = false;            // every player is home (or out): the results follow
    this.loadTimer = null;
    this.lateTimer = null;           // half have loaded: the others' last chance (LATE_WAIT)
    this.loadEnds = null;            // server ms the loading ends at the latest (in the room's state)
    this.finishTimer = null;
    this.races = 0;                  // races run: the race message's n (which race a returning player had)
    this.startAt = null;             // server ms of the race's start (its go), for a player coming back
    this.results = null;             // { n, msg }: the race's results as sent, for a player coming back
    this.barredTabs = new Map();     // page (tab id) -> ms until it may join again (the host took it out)
  }

  /** Bars a player (its page) from joining again for ms. */
  bar(player, ms) {
    this.barredTabs.set(player.tab ?? player.id, Date.now() + ms);
  }

  /** Whether a player (its page) is barred from joining now. */
  barred(player) {
    const now = Date.now();
    for (const [tab, until] of this.barredTabs) if (until <= now) this.barredTabs.delete(tab);
    return this.barredTabs.has(player.tab ?? player.id);
  }

  stopTimers() {
    clearTimeout(this.loadTimer);
    clearTimeout(this.lateTimer);
    clearTimeout(this.finishTimer);
    this.loadTimer = this.lateTimer = this.finishTimer = null;
    this.loadEnds = null;
  }

  /** Players may join it from the list: public, in its lobby and not full. */
  get open() {
    return this.public && this.phase === 'lobby' && this.players.length < this.max;
  }

  /** Whether this player is in the room's race (the one on, or the last one after it). */
  racing(client) {
    return this.cars.has(client.id);
  }

  /** The cup is over (its last race run, or the room closes). */
  endChamp() {
    if (this.champ) clearTimeout(this.champ.nextTimer);
    this.champ = null;
  }

  /** No race any more: a new one starts, or the room closes. */
  clearRace() {
    this.stopTimers();
    this.race = null;
    this.cars.clear();
    this.loaded.clear();
    this.finishes.clear();
    this.distance.clear();
    this.playerFinished = false;
    this.dnfAt = null;
    this.allHome = false;
    this.startAt = null;
    this.results = null;
  }

  /** The room as its players see it (the room message). Players who disconnect leave the room at
   * once, so every player in it is connected. */
  state() {
    return {
      code: this.code,
      name: this.name,
      public: this.public,
      max: this.max,
      open: this.open,
      host: this.host,
      phase: this.phase,
      track: this.track,
      ai: this.ai,
      mode: this.mode,
      cup: this.cup,
      champ: this.champ?.state() ?? null,
      loadEnds: this.phase === 'loading' ? this.loadEnds : null,
      players: this.players.map((p) => ({ id: p.id, name: p.name, choice: p.choice, ready: p.ready, connected: !p.away,
        ...(this.phase === 'loading' && { loaded: this.loaded.has(p.id) }) })),
    };
  }

  /** The room in the room list. */
  entry() {
    const host = this.players.find((player) => player.id === this.host);
    return {
      code: this.code, name: this.name, host: host?.name ?? '', hostDriver: host?.choice?.driver ?? null,
      players: this.players.length, max: this.max, track: this.track, phase: this.phase, open: this.open,
      created: this.created, mode: this.mode, cup: this.mode === 'cup' ? this.cup : null,
      event: this.champ ? this.champ.event + 1 : null, events: this.champ ? this.champ.cup.events.length : null,
    };
  }
}

/** A championship on in a room: its cup, the race it is at, the field of cars racing it (fixed at
 * its start, less the players who leave) and their points. */
class Champ {
  constructor(cup) {
    this.cup = cup;                  // { id, name, laps, events: [track ids] }
    this.event = 0;                  // the race on, or just run (0 is the first)
    this.cars = [];                  // { id, name, choice, ai }: the AI racers, then the players (the
                                     // game's ChampTable order, its tie-break of last resort)
    this.points = new Map();         // car id -> points so far
    this.gained = new Map();         // car id -> points from the last race
    this.standings = [];             // car ids, best first
    this.aiGrid = [];                // car ids in their grid order: the AI racers in front,
    this.playerGrid = [];            // the players behind them
    this.waiting = new Set();        // between races: the players still to press Continue
    this.nextAt = null;              // server ms: the next race starts then at the latest
    this.nextTimer = null;
  }

  /** What the room state says of it. */
  state() {
    return {
      cup: this.cup.id, name: this.cup.name, event: this.event + 1, events: this.cup.events.length,
      waiting: [...this.waiting], nextAt: this.nextAt,
    };
  }

  /** The standings as the results give them: [{ id, name, ai, choice, points, gained }]. */
  table() {
    const byId = new Map(this.cars.map((car) => [car.id, car]));
    return this.standings.filter((id) => byId.has(id)).map((id) => {
      const car = byId.get(id);
      return { id, name: car.name, ai: car.ai, choice: car.choice, points: this.points.get(id) ?? 0, gained: this.gained.get(id) ?? 0 };
    });
  }

  /** A player left the cup: their car and points go. */
  drop(id) {
    this.cars = this.cars.filter((car) => car.id !== id);
    this.playerGrid = this.playerGrid.filter((car) => car !== id);
    this.standings = this.standings.filter((car) => car !== id);
    this.points.delete(id);
    this.gained.delete(id);
    this.waiting.delete(id);
  }
}

export class Online {
  /** root: the game's folder (the cars, drivers, tracks and cups come from its assets/ui).
   * worker, workers, bus: this one's number of how many (see the top), and its way to the others
   * (bus.send(msg, socket?): to server/workers.js; null when it runs alone); idFrom: its first
   * player number (a worker started again counts on from higher up, as players who moved away
   * from it before keep their ids).
   * loadWait, finishWait and nextWait (ms) are for tests. */
  constructor({ root, worker = 0, workers = 1, bus = null, idFrom = 1, loadWait = LOAD_WAIT, lateWait = LATE_WAIT, finishWait = FINISH_WAIT, nextWait = NEXT_WAIT }) {
    this.worker = worker;
    this.workers = workers;
    this.bus = bus;
    // its room codes start with these letters (all of them when it runs alone)
    this.codeLetters = [...CODE_LETTERS].filter((letter, i) => i % workers === worker);
    this.remoteRooms = new Map();    // worker -> its public rooms (room list entries)
    this.globalOnline = 0;           // the players online on every worker (from server/workers.js)
    this.reportTimer = null;
    this.reportedAt = 0;
    const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
    const garage = read('assets/ui/garage.json');
    this.cars = garage.cars.map((car) => car.id);                                  // garage.json order
    this.ownPaint = new Map(garage.cars.map((car) => [car.id, car.paint.id]));     // each car's own paint
    this.paints = new Set(garage.paints.map((paint) => paint.id));                 // the named paints (any car)
    this.drivers = garage.drivers.map((d) => ({ id: d.id, name: d.name, aiPaint: d.aiPaint?.id ?? null }));
    this.driverIds = new Set(this.drivers.map((driver) => driver.id));
    this.aiCars = garage.aiCars.filter((id) => this.ownPaint.has(id));             // the cars AI racers drive
    this.maxPlayers = MAX_PLAYERS;
    const quickRace = read('assets/ui/quick_race.json').tracks;
    this.tracks = quickRace.map((track) => track.id);
    // a track's own laps (quick_race.json laps: a one-way course like Sunset Summit is 1), else LAPS
    this.trackLaps = new Map(quickRace.filter((track) => Number.isInteger(track.laps) && track.laps > 0).map((track) => [track.id, track.laps]));
    // the tracks every game has: those from before the games said which they have (hello tracks,
    // since 1.3.1); a newer one (quick_race.json since) needs that update. Their names, for the
    // messages, and the version to update to (version.json)
    this.oldTracks = new Set(quickRace.filter((track) => !track.since).map((track) => track.id));
    this.trackNames = new Map(quickRace.map((track) => [track.id, track.name ?? track.id]));
    this.latest = (() => { try { return read('version.json').version; } catch { return null; } })();
    if (!this.cars.length || !this.drivers.length || !this.aiCars.length || !this.tracks.length) {
      throw new Error('garage.json or quick_race.json has no cars, drivers or tracks');
    }
    // the cups (ui/cups.json; without it the rooms run single races only), each on known tracks
    let cups = null;
    try {
      cups = read('assets/ui/cups.json');
    } catch (error) {
      log(`no championships: assets/ui/cups.json could not be read (${error.message})`);
    }
    this.cups = new Map();
    for (const cup of Array.isArray(cups?.cups) ? cups.cups : []) {
      if (typeof cup?.id !== 'string' || !Array.isArray(cup.events) || !cup.events.length) continue;
      if (!cup.events.every((track) => this.tracks.includes(track))) continue;
      this.cups.set(cup.id, { id: cup.id, name: String(cup.name ?? cup.id), laps: Number(cup.laps) || LAPS, events: [...cup.events] });
    }
    this.points = Array.isArray(cups?.points) && cups.points.every(Number.isFinite) ? cups.points : POINTS;
    this.loadWait = loadWait;
    this.lateWait = lateWait;
    this.finishWait = finishWait;
    this.nextWait = nextWait;
    // tests: every connection held back as a slow or lossy network would (server/net-emulation.js)
    this.emulation = emulationFromEnv();
    if (this.emulation) log(`network emulation: ${JSON.stringify(this.emulation)}`);
    if (this.emulation?.control) lagWatch(log);  // tests: say when the server itself held everything up
    this.clients = new Set();
    this.addresses = new Map();      // address -> its connections
    this.rooms = new Map();          // code -> Room
    this.seats = new Map();          // token -> a player whose connection dropped: its seat, kept RESUME_WAIT
    this.nextId = idFrom;
    // the room list: the browsers watching it, and the rooms message as last made
    this.watchers = new Set();
    this.listData = null;            // JSON text in a Buffer
    this.listVersion = 0;
    this.listStale = true;           // a public room changed since it was made
    this.listMadeAt = 0;
    this.listTimer = null;
    this.listDue = Infinity;         // when the timer goes off
    // the players online: open pages (tab id -> its connections) and the connections hearing the count
    this.tabs = new Map();
    this.presence = new Set();
    this.onlineSent = -1;            // the count as last sent
    this.onlineSentAt = 0;
    this.onlineTimer = null;
    this.sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false, clientTracking: false });
    this.sockets.on('error', (error) => logError('sockets:', error));
    // the fast lane's WebRTC way (server/fast-lane.js; without it the WebSockets carry it all)
    this.lanes = new FastLanes({
      deliver: safely('fast lane', (client, data) => this.fastIn(client, data)),
      reply: (client, msg) => this.#send(client, msg),
      log,
    });
    setInterval(safely('heartbeat', () => this.#heartbeat()), HEARTBEAT).unref();
  }

  /** A request to open a WebSocket on /net (server.js hands them over). */
  upgrade(req, socket, head) {
    socket.on('error', () => {});    // the browser gone in the middle of the handshake: nothing to do
    const address = addressOf(req);
    if (this.clients.size >= MAX_CONNECTIONS || (this.addresses.get(address) ?? 0) >= MAX_PER_ADDRESS) {
      log(`refused a connection from ${address}: too many connections`);
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    this.sockets.handleUpgrade(req, socket, head, (ws) => this.#connect(ws, address));
  }

  #connect(ws, address) {
    const client = this.#enter(new Client(this.#newId(), ws, address));
    client.helloTimer = setTimeout(safely('hello wait', () => {
      if (!client.said) this.#hangUp(client, 1008, 'no hello');
    }), HELLO_WAIT);
  }

  /** A player id no other worker gives: p<n * workers + worker> (p1, p2... when it runs alone). */
  #newId() {
    return `p${this.nextId++ * this.workers + this.worker}`;
  }

  /** A connection is in: counted, and heard. */
  #enter(client) {
    const ws = client.ws;
    client.link = this.emulation ? new Link(this.emulation.config) : null;     // tests: an emulated network
    this.clients.add(client);
    this.addresses.set(client.address, (this.addresses.get(client.address) ?? 0) + 1);
    const message = safely('message', (data, isBinary) => this.#message(client, data, isBinary));
    ws.on('message', (data, isBinary) => (client.link ? client.link.stream('in', () => message(data, isBinary)) : message(data, isBinary)));
    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('error', (error) => log(`${client.id}: ${error.message}`));
    ws.on('close', safely('close', () => {
      clearTimeout(client.helloTimer);
      this.#closed(client);
    }));
    return client;
  }

  /** Every HEARTBEAT the server pings every connection (the browser answers by itself, even in a
   * background tab); one that hasn't answered since the last ping has gone without a word. */
  #heartbeat() {
    for (const client of this.clients) {
      try {
        if (!client.alive) {
          client.gone = true;
          client.ws.terminate();     // its 'close' takes it out of its room
          continue;
        }
        client.alive = false;
        client.ws.ping();
      } catch (error) {
        logError(`heartbeat ${client.id}:`, error);
      }
    }
  }

  #closed(client) {
    if (!this.#forget(client)) return;
    client.gone = true;
    this.watchers.delete(client);
    this.presence.delete(client);
    if (client.room && client.token) return this.#keepSeat(client);   // (its fast lane too)
    this.lanes.close(client);
    this.#leaveRoom(client);
  }

  /** A player's connection dropped (not a leave: networks blink, phones change towers): its seat and
   * car stay RESUME_WAIT for it to come back on a new connection (hello with resume), shown away
   * (connected false) meanwhile; then it leaves as if it had left. */
  #keepSeat(client) {
    this.seats.set(client.token, client);
    client.away = setTimeout(safely('seat kept', () => {
      client.away = null;
      if (this.seats.get(client.token) !== client) return;
      this.seats.delete(client.token);
      log(`${client.id} did not come back to room ${client.room?.code}`);
      this.lanes.close(client);
      this.#leaveRoom(client);
    }), RESUME_WAIT);
    log(`${client.id} dropped out of room ${client.room.code}: its seat is kept`);
    this.#sendRoom(client.room);
    if (client.room.phase === 'loading') this.#checkLoaded(client.room);
  }

  /** A connection is out of the server's counts (its page, its address): it closed, or it moves to
   * another worker. false if it was out already. */
  #forget(client) {
    if (!this.clients.delete(client)) return false;
    if (client.tab) this.#tabGone(client.tab);
    const left = (this.addresses.get(client.address) ?? 1) - 1;
    if (left > 0) this.addresses.set(client.address, left);
    else this.addresses.delete(client.address);
    return true;
  }

  /** A page has one more connection here (the players-online count: other workers' too). */
  #tabCame(tab) {
    const count = (this.tabs.get(tab) ?? 0) + 1;
    this.tabs.set(tab, count);
    if (!this.bus) this.#onlineChanged();
    else if (count === 1) this.bus.send({ t: 'tab', tab, on: true });
  }

  #tabGone(tab) {
    const count = (this.tabs.get(tab) ?? 1) - 1;
    if (count > 0) this.tabs.set(tab, count);
    else this.tabs.delete(tab);
    if (!this.bus) this.#onlineChanged();
    else if (count <= 0) this.bus.send({ t: 'tab', tab, on: false });
  }

  /** The players online: the pages open here, or on every worker (as server/workers.js counts them). */
  #onlineCount() {
    return this.bus ? this.globalOnline : this.tabs.size;
  }

  /** The server disconnects a browser that broke the rules; its player leaves its room at once. */
  #hangUp(client, code, why) {
    if (client.gone) return;
    client.gone = true;
    log(`${client.id} disconnected: ${why}`);
    this.#leaveRoom(client);
    client.ws.close(code, why);
  }

  /** A message that breaks the rules is dropped (the first few of each browser are logged). */
  #ignore(client, why) {
    if (++client.ignored <= 3) log(`${client.id}: dropped a message (${why})`);
  }

  /** Counts a message: false (and the browser is disconnected) past RATE a second over the last
   * RATE_SECONDS seconds. */
  #count(client) {
    const second = Math.floor(Date.now() / 1000);
    for (let s = Math.max(client.second + 1, second - RATE_SECONDS + 1); s <= second; s++) client.counts[s % RATE_SECONDS] = 0;
    client.second = Math.max(client.second, second);
    client.counts[second % RATE_SECONDS]++;
    let sum = 0;
    for (const n of client.counts) sum += n;
    if (sum <= RATE * RATE_SECONDS) return true;
    this.#hangUp(client, 1008, 'too many messages');
    return false;
  }

  #message(client, data, isBinary) {
    if (client.moving) return client.moving.pending.push([data, isBinary]);    // for the next worker
    if (client.gone) return;
    client.alive = true;
    if (isBinary) return this.fastIn(client, data);     // a fast packet on its WebSocket (own budget)
    if (!this.#count(client)) return;
    if (data.length > MAX_MESSAGE) return this.#ignore(client, `${data.length} bytes`);
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return this.#ignore(client, 'not JSON');
    }
    if (msg === null || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') {
      return this.#ignore(client, 'no type');
    }
    if (!client.said && msg.t !== 'hello' && msg.t !== 'ping') return this.#ignore(client, `${msg.t.slice(0, 20)} before hello`);
    try {
      this.#handle(client, msg, data);
    } catch (error) {
      logError(`${msg.t.slice(0, 20)} from ${client.id}:`, error);
    }
  }

  #handle(client, msg, data) {
    switch (msg.t) {
      case 'hello': return this.#hello(client, msg);
      case 'ping': return this.#ping(client, msg);
      case 'rooms': return this.#watch(client, msg);
      case 'create': return this.#create(client, msg);
      case 'join': return this.#join(client, msg);
      case 'leave': return this.#leaveRoom(client);
      case 'kick': return this.#kick(client, msg);
      case 'choose': return this.#choose(client, msg);
      case 'ready': return this.#ready(client, msg);
      case 'track': return this.#track(client, msg);
      case 'settings': return this.#settings(client, msg);
      case 'start': return this.#start(client);
      case 'loaded': return this.#loaded(client);
      case 'state': return this.#state(client, msg, data);
      case 'event': return this.#event(client, msg, data);
      case 'back': return this.#back(client);
      case 'next': return this.#next(client);
      case 'emu': return this.#emu(client, msg);
      case 'rtc': return this.lanes.signal(client, msg);
      default: return this.#ignore(client, `type ${msg.t.slice(0, 20)}`);
    }
  }

  // ---- sending ------------------------------------------------------------------------------
  // A message is made into JSON text once, however many players it goes to.

  /** Sends a message (JSON text in a Buffer). A state skips a browser that is behind: the next
   * one will do. */
  #write(client, data, isState = false) {
    const ws = client.ws;
    if (ws.readyState !== WebSocket.OPEN) return;
    const waiting = ws.bufferedAmount;
    if (waiting > STUCK) {
      if (!client.gone) {
        client.gone = true;
        log(`${client.id} disconnected: ${waiting} bytes behind`);
        ws.terminate();              // its 'close' takes it out of its room
      }
      return;
    }
    if (isState && waiting > BEHIND) return;
    if (client.link) client.link.stream('out', () => ws.readyState === WebSocket.OPEN && ws.send(data, { binary: false }));
    else ws.send(data, { binary: false });
  }

  #send(client, msg) {
    this.#write(client, Buffer.from(JSON.stringify(msg)));
  }

  #sendAll(room, msg) {
    const data = Buffer.from(JSON.stringify(msg));
    for (const player of room.players) this.#write(player, data);
  }

  /** The room's state to all its players (and, for a public room, the room list may change). */
  #sendRoom(room) {
    this.#sendAll(room, { t: 'room', room: room.state() });
    if (room.public) this.#listChanged();
  }

  #error(client, code, message) {
    this.#send(client, { t: 'error', code, message });
  }

  /** Passes a state or an event on to the room's other players as it came, with the sender's id
   * added at its end (after any "from" the sender may have put in, so it is the one that counts).
   * racersOnly: to the players of the room's race only (not those who joined since). */
  #relay(room, client, data, isState, racersOnly = false) {
    if (room.players.length < 2) return;
    const out = Buffer.concat([data.subarray(0, data.lastIndexOf(0x7d)), client.from]);   // 0x7d: its closing }
    for (const player of room.players) {
      if (player !== client && (!racersOnly || room.racing(player))) this.#write(player, out, isState);
    }
  }

  // ---- the fast lane (v5, see the top) ----------------------------------------------------------

  /** A fast packet from a browser (FAST, then its data), off its WebSocket or its data channel:
   * within its budget, passed on to its room as its states are, the sender's id stamped on it. */
  fastIn(client, data) {
    if ((client.gone && !client.away) || client.moving) return;      // (a kept seat's lane still counts)
    if (!client.said) return this.#ignore(client, 'binary before hello');
    const now = Date.now();
    if (now - client.fastSince >= RATE_SECONDS * 1000) {
      client.fastSince = now;
      client.fastCount = 0;
    }
    if (++client.fastCount > FAST_FLOOD * RATE_SECONDS) return this.#hangUp(client, 1008, 'too many fast packets');
    if (data.length < 2 || data.length > FAST_MAX + 1 || data[0] !== FAST) {
      return this.#ignore(client, `binary message of ${data.length} bytes, kind ${data[0]}`);
    }
    const seconds = (now - client.fastAt) / 1000;
    client.fastAt = now;
    client.fastPackets = Math.min(FAST_BURST, client.fastPackets + seconds * FAST_RATE);
    client.fastBytes = Math.min(FAST_BURST_BYTES, client.fastBytes + seconds * FAST_BYTES);
    if (client.fastPackets < 1 || client.fastBytes < data.length) {
      if (++client.fastDropped === 1) log(`${client.id}: fast packets over the budget dropped`);
      return;
    }
    client.fastPackets -= 1;
    client.fastBytes -= data.length;
    const room = client.room;
    if (!room?.race || room.players.length < 2 || this.#stale(room, client)) return;
    const after = room.phase === 'lobby' || room.phase === 'results';
    if (after && !room.racing(client)) return;
    const out = Buffer.concat([client.fastFrom, data.subarray(1)]);
    for (const player of room.players) {
      if (player !== client && (!after || room.racing(player))) this.#sendFast(player, out);
    }
  }

  /** A fast packet to a browser: on its data channel while that is up, else on its WebSocket (one
   * that is behind skips it: the next will do). */
  #sendFast(player, data) {
    if ((player.gone && !player.away) || this.lanes?.send(player, data)) return;
    const ws = player.ws;
    if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > FAST_BEHIND) return;
    if (player.link) player.link.stream('out', () => ws.readyState === WebSocket.OPEN && ws.send(data, { binary: true }));
    else ws.send(data, { binary: true });
  }

  // ---- the messages ---------------------------------------------------------------------------

  #hello(client, msg) {
    // a player coming back (its connection dropped): to the worker with its room, then its seat
    const resume = !client.said && msg.resume !== null && typeof msg.resume === 'object' ? msg.resume : null;
    const code = typeof resume?.code === 'string' && CODE.test(resume.code) ? resume.code : null;
    if (this.bus && code && this.#ownerOf(code) !== this.worker) return this.#moveTo(client, this.#ownerOf(code), msg);
    if (msg.version !== 1 && !client.said) log(`${client.id} says hello with version ${JSON.stringify(msg.version)?.slice(0, 20)} (this is 1)`);
    if (!client.said) {              // its page counts as online (a connection without a tab id: on its own)
      client.tab = typeof msg.tab === 'string' && TAB_ID.test(msg.tab) ? msg.tab : `~${client.id}`;
      this.#tabCame(client.tab);
    }
    client.said = true;
    client.helloName = cleanName(msg.name);
    if (Array.isArray(msg.tracks)) client.tracks = new Set(msg.tracks.filter((id) => this.tracks.includes(id)));
    client.app = appOf(msg);
    // an out-of-date game (a page's players-online connection, presence, is let be)
    if (msg.presence !== true && !atLeast(client.app, MIN_APP)) client.outdated = true;
    const seat = resume && typeof resume.token === 'string' ? this.seats.get(resume.token) : undefined;
    if (seat && seat.id === resume.id && seat.room?.code === code && !client.outdated) {
      this.#resume(client, seat, resume);
    } else {
      client.token = randomBytes(16).toString('hex');
      this.#send(client, { t: 'welcome', id: client.id, time: Date.now(), token: client.token, ...(resume && { resumed: false }) });
    }
    if (client.outdated) setTimeout(safely('outdated', () => this.#outdated(client)), OUTDATED_AFTER);
    if (msg.presence === true && !client.presence) {
      client.presence = true;
      this.presence.add(client);
      this.#send(client, { t: 'online', count: this.#onlineCount() });
    }
  }

  /** A player is back on a new connection: it takes its seat again (its id, name, car, ready),
   * the room sees it connected, and it hears what it missed (#catchUp). */
  #resume(client, seat, resume) {
    const room = seat.room;
    clearTimeout(seat.away);
    seat.away = null;
    this.seats.delete(seat.token);
    client.setId(seat.id);
    client.name = seat.name;
    client.choice = seat.choice;
    client.ready = seat.ready;
    client.room = room;
    client.token = randomBytes(16).toString('hex');
    room.players[room.players.indexOf(seat)] = client;
    seat.room = null;
    this.lanes.handOver(seat, client);   // its WebRTC lane, if it stayed up, goes on as it was
    log(`${client.id} is back in room ${room.code}`);
    this.#send(client, { t: 'welcome', id: client.id, time: Date.now(), token: client.token, resumed: true });
    this.#sendRoom(room);
    this.#catchUp(client, room, resume);
  }

  /** What a player coming back missed of its race: the race itself if a new one started (a cup's
   * next), its start, the finish countdown, the results, and the players who left meanwhile. resume
   * says what it has: race (the race message's n), go, dnf, results (true if it got them). */
  #catchUp(client, room, resume) {
    const race = room.race;
    if (!race || !room.racing(client)) return;
    const same = race.n === resume.race;
    if (!same) this.#send(client, { t: 'race', race });
    if (room.startAt !== null && (!same || resume.go !== true)) this.#send(client, { t: 'go', startAt: room.startAt });
    if (room.dnfAt !== null && (!same || resume.dnf !== true)) this.#send(client, { t: 'dnf', at: room.dnfAt });
    if (room.results?.n === race.n && (!same || resume.results !== true)) this.#send(client, room.results.msg);
    for (const car of race.grid) {
      if (!car.ai && !room.players.some((player) => player.id === car.id)) this.#send(client, { t: 'left', id: car.id });
    }
  }

  /** The pages open changed: the count goes to the connections hearing it, at most every
   * ONLINE_EVERY ms (a burst of comings and goings is one message). */
  #onlineChanged() {
    if (this.onlineTimer) return;
    const wait = Math.max(0, this.onlineSentAt + ONLINE_EVERY - Date.now());
    this.onlineTimer = setTimeout(safely('online count', () => {
      this.onlineTimer = null;
      const count = this.#onlineCount();
      if (count === this.onlineSent) return;
      this.onlineSent = count;
      this.onlineSentAt = Date.now();
      const data = Buffer.from(JSON.stringify({ t: 'online', count }));
      for (const client of this.presence) this.#write(client, data);
    }), wait);
    this.onlineTimer.unref?.();
  }

  #ping(client, msg) {
    if (!Number.isFinite(msg.c)) return this.#ignore(client, 'ping without c');
    this.#send(client, { t: 'pong', c: msg.c, s: Date.now() });
  }

  /** The name a create or join brings: its own, or the one the browser said hello with. */
  #nameOf(client, msg) {
    return msg.name === undefined ? client.helloName : cleanName(msg.name);
  }

  /** A new room: room { name, public } (both may be left out: "Bob's Race", public). */
  #create(client, msg) {
    if (client.outdated) return this.#outdated(client, true);
    const name = this.#nameOf(client, msg);
    if (!name) return this.#error(client, 'bad-name', 'Enter a name of 1 to 16 characters.');
    const wish = msg.room !== null && typeof msg.room === 'object' ? msg.room : {};
    this.#leaveRoom(client);
    this.watchers.delete(client);    // in a room now: no more room list
    const room = new Room(this.#newCode(), client.id, this.tracks[0], this.maxPlayers);
    room.name = cleanText(wish.name, ROOM_NAME_LENGTH) ?? roomNameOf(name);
    room.public = typeof wish.public === 'boolean' ? wish.public : true;
    room.cup = this.cups.keys().next().value ?? null;     // the first cup, until the host picks one
    this.rooms.set(room.code, room);
    this.#seat(room, client, name, msg.choice);
    log(`room ${room.code} opened by ${client.id} (${room.public ? 'public' : 'private'})`);
    this.#sendRoom(room);
  }

  #join(client, msg) {
    if (client.outdated) return this.#outdated(client, true);
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    if (this.bus && CODE.test(code) && this.#ownerOf(code) !== this.worker) return this.#moveTo(client, this.#ownerOf(code), msg);
    const room = CODE.test(code) ? this.rooms.get(code) : undefined;
    if (room && room === client.room) return this.#send(client, { t: 'room', room: room.state() });
    const name = this.#nameOf(client, msg);
    if (!name) return this.#error(client, 'bad-name', 'Enter a name of 1 to 16 characters.');
    if (!room) return this.#error(client, 'not-found', 'There is no room with that code.');
    if (room.champ) return this.#error(client, 'started', `That room is racing the ${room.champ.cup.name}. Try again once it is over.`);
    if (room.phase !== 'lobby') return this.#error(client, 'started', 'That room is racing. Try again after the race.');
    if (room.players.length >= this.maxPlayers) return this.#error(client, 'full', `That room is full (${this.maxPlayers} players).`);
    if (room.barred(client)) {
      return this.#error(client, atLeast(client.app, '2.0.0') ? 'kicked' : 'full', 'The host removed you from this room. You can join it again in a minute.');
    }
    this.#leaveRoom(client);
    this.watchers.delete(client);    // in a room now: no more room list
    this.#seat(room, client, name, msg.choice);
    log(`${client.id} joined room ${room.code} (${room.players.length} players)`);
    this.#sendRoom(room);
    this.#tellBehind(room, [client]);
  }

  /** Puts a player in a room with the car, driver and paint it wished for (a driver another player
   * has too is fine); with no driver wished for, the first one nobody has (garage.json order). */
  #seat(room, client, name, wish) {
    const taken = new Set(room.players.map((player) => player.choice.driver));
    const choice = this.#choice(wish, null);
    if (!choice.driver) choice.driver = (this.drivers.find((d) => !taken.has(d.id)) ?? this.drivers[0]).id;
    client.name = uniqueName(room, name);
    client.choice = choice;
    client.ready = false;
    client.room = room;
    room.players.push(client);
  }

  /** A checked { car, driver, paint }: garage.json's ids only. What is missing or unknown stays as
   * it was (current), or is the first car, no driver yet, and the car's own paint. */
  #choice(wish, current) {
    const w = wish !== null && typeof wish === 'object' ? wish : {};
    const car = this.ownPaint.has(w.car) ? w.car : current?.car ?? this.cars[0];
    const driver = this.driverIds.has(w.driver) ? w.driver : current?.driver ?? null;
    const fits = (paint) => paint === this.ownPaint.get(car) || this.paints.has(paint);   // as the car select offers
    const paint = fits(w.paint) ? w.paint : current?.car === car && fits(current.paint) ? current.paint : this.ownPaint.get(car);
    return { car, driver, paint };
  }

  /** A new room's code: its first letter one of this worker's (#ownerOf), the rest any. */
  #newCode() {
    for (;;) {
      let code = this.codeLetters[randomInt(this.codeLetters.length)];
      for (let i = 1; i < 4; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** The worker a room code belongs to (by its first letter). */
  #ownerOf(code) {
    return CODE_LETTERS.indexOf(code[0]) % this.workers;
  }

  /** A player leaves its room (leave, a new room, or gone). An empty room closes; if the host
   * left, the next player to have joined takes over (and, in a race, drives the AI racers). */
  #leaveRoom(client) {
    const room = client.room;
    if (!room) return;
    const racer = room.racing(client);
    room.players.splice(room.players.indexOf(client), 1);
    client.room = null;
    client.choice = null;
    client.ready = false;
    if (!room.players.length) {
      room.clearRace();
      room.endChamp();
      this.rooms.delete(room.code);
      log(`room ${room.code} closed`);
      if (room.public) this.#listChanged();
      return;
    }
    // in a cup: their car and points leave it (the races still to come, the standings)
    room.champ?.drop(client.id);
    // left: its car leaves the race (the one on, or the last one the racers may still look at)
    if (room.phase !== 'lobby' || racer) this.#sendAll(room, { t: 'left', id: client.id });
    if (room.host === client.id) {
      room.host = room.players[0].id;
      this.#sendAll(room, { t: 'host', id: room.host });
    }
    this.#sendRoom(room);
    if (room.phase === 'loading') this.#checkLoaded(room);
    else if (room.phase === 'racing') this.#checkFinished(room);
    else if (room.phase === 'results' && room.champ && !room.champ.waiting.size) this.#nextRace(room);
  }

  /** The host takes a player out of the room, in its lobby (kick { id }): out of it at once (its
   * seat too, if it is away), told so, and barred from the room for KICK_BAN. */
  #kick(client, msg) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (room.host !== client.id) return this.#error(client, 'not-host', 'Only the host can remove a player.');
    const player = room.players.find((p) => p.id === msg.id);
    if (!player || player === client) return this.#ignore(client, 'kick: no such other player');
    room.bar(player, KICK_BAN);
    log(`${client.id} removed ${player.id} from room ${room.code}`);
    const by = client.name;
    const name = room.name || `room ${room.code}`;
    if (player.away) {                // dropped out, its seat kept: the seat goes
      clearTimeout(player.away);
      player.away = null;
      this.seats.delete(player.token);
      this.lanes.close(player);
      this.#leaveRoom(player);
      return;
    }
    this.#leaveRoom(player);
    if (atLeast(player.app, '2.0.0')) {
      this.#send(player, { t: 'kicked', by, room: name });
      return;
    }
    // an older game knows no kicked: it hears why, then the connection goes (its Connection Lost)
    this.#error(player, 'kicked', `${by} removed you from the room.`);
    setTimeout(safely('kicked', () => this.#hangUp(player, 4000, 'removed from the room')), KICK_HANG_UP);
  }

  #choose(client, msg) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (msg.choice === null || typeof msg.choice !== 'object') return this.#ignore(client, 'choose without a choice');
    client.choice = this.#choice(msg.choice, client.choice);
    this.#sendRoom(room);
  }

  #ready(client, msg) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (typeof msg.ready !== 'boolean') return this.#ignore(client, 'ready not true or false');
    client.ready = msg.ready;
    this.#sendRoom(room);
  }

  #track(client, msg) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (room.host !== client.id) return this.#error(client, 'not-host', 'Only the host picks the track.');
    if (!this.tracks.includes(msg.track)) return this.#ignore(client, 'unknown track');
    room.track = msg.track;
    this.#sendRoom(room);
    this.#tellBehind(room, room.players, true);
  }

  /** Tells a game from before 1.3.1 to update; refused: its create or join is turned down first
   * (as full, a refusal its game knows, which ends the request; this message, after it, is what
   * its message box shows). */
  #outdated(client, refused = false) {
    if (refused) this.#error(client, 'full', 'This game is out of date.');
    const version = this.latest ? `version ${this.latest}` : 'the newest version';
    this.#error(client, 'update', `Your game is out of date. To race online, update it to ${version}: in the app, the Update button on the title screen (or vectorunit.someless.top/online-multiplayer); in a browser, reload the page.`);
  }

  /** Whether a player's game has a track. */
  #has(player, track) {
    return (player.tracks ?? this.oldTracks).has(track);
  }

  /** The players of a room whose game lacks its track (a single race's: a cup's are old ones). */
  #behind(room) {
    return room.mode === 'cup' ? [] : room.players.filter((player) => !this.#has(player, room.track));
  }

  /** Tells those of `players` whose game lacks the room's track that it needs the update; with
   * host, the host too, which of its players can't race it. */
  #tellBehind(room, players, host = false) {
    const behind = this.#behind(room).filter((player) => players.includes(player));
    const track = this.trackNames.get(room.track) ?? room.track;
    const update = this.latest ? `update the game to version ${this.latest}` : 'update the game';
    for (const player of behind) {
      this.#error(player, 'update', `This room races ${track}, a new track. To race it, ${update} (the Update button on the title screen), or ask the host to pick another track.`);
    }
    const owner = room.players.find((player) => player.id === room.host);
    if (host && behind.length && owner && !behind.includes(owner)) this.#error(owner, 'update', this.#behindText(behind, track));
  }

  #behindText(behind, track) {
    const names = behind.map((player) => player.name);
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    return `${who} can't race ${track} yet: ${behind.length === 1 ? 'their game needs' : 'their games need'} the update${this.latest ? ` to version ${this.latest}` : ''}. Pick another track, or wait for them to update.`;
  }

  /** The host's settings, any of: ai (fill the race with AI racers), name (the room's; empty:
   * "<host>'s Race"), public (in the room list, or joined by its code only), mode ('race': a
   * single race; 'cup': a championship, when the server has cups) and cup (which one). */
  #settings(client, msg) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (room.host !== client.id) return this.#error(client, 'not-host', 'Only the host changes the settings.');
    let changed = false;
    if (typeof msg.ai === 'boolean') {
      room.ai = msg.ai;
      changed = true;
    }
    if (typeof msg.name === 'string') {
      room.name = cleanText(msg.name, ROOM_NAME_LENGTH) ?? roomNameOf(client.name);
      changed = true;
    }
    if (typeof msg.public === 'boolean') {
      if (room.public !== msg.public) this.#listChanged();     // into the list, or out of it
      room.public = msg.public;
      changed = true;
    }
    if (typeof msg.cup === 'string' && this.cups.has(msg.cup)) {
      room.cup = msg.cup;
      changed = true;
    }
    if (msg.mode === 'race' || (msg.mode === 'cup' && this.cups.size)) {
      room.mode = msg.mode;
      room.cup ??= this.cups.keys().next().value;
      changed = true;
    }
    if (!changed) return this.#ignore(client, 'settings without ai, name, public, mode or cup');
    this.#sendRoom(room);
  }

  // ---- the race -------------------------------------------------------------------------------

  #start(client) {
    const room = client.room;
    if (!room || room.phase !== 'lobby') return;
    if (room.host !== client.id) return this.#error(client, 'not-host', 'Only the host starts the race.');
    if (room.players.some((player) => player.id !== room.host && !player.ready)) {
      return this.#error(client, 'not-ready', 'Not every player is ready.');
    }
    const behind = this.#behind(room);
    if (behind.length) {
      this.#tellBehind(room, behind.filter((player) => player !== client));
      return this.#error(client, 'update', behind.includes(client)
        ? `This room races ${this.trackNames.get(room.track) ?? room.track}, a new track your game doesn't have yet. Update the game${this.latest ? ` to version ${this.latest}` : ''}, or pick another track.`
        : this.#behindText(behind, this.trackNames.get(room.track) ?? room.track));
    }
    if (room.mode === 'cup') {
      const cup = this.cups.get(room.cup);
      if (!cup) return this.#error(client, 'no-cup', 'There are no championships on this server.');
      room.champ = this.#newChamp(room, cup);
      log(`room ${room.code}: the ${cup.name} starts, ${room.champ.cars.length} cars`);
    }
    this.#startRace(room);
  }

  /** The room's next race: dealt (a cup's from its field), then everyone loads it. */
  #startRace(room) {
    room.clearRace();
    room.race = room.champ ? this.#dealCup(room) : this.#deal(room);
    room.race.n = ++room.races;
    for (const car of room.race.grid) room.cars.set(car.id, car);
    room.phase = 'loading';
    room.loadTimer = setTimeout(safely('load wait', () => this.#go(room)), this.loadWait);
    room.loadEnds = Date.now() + this.loadWait;
    log(`room ${room.code}: race on ${room.race.track}, ${room.players.length} players, ${room.race.grid.length} cars`);
    this.#sendAll(room, { t: 'race', race: room.race });
    this.#sendRoom(room);
  }

  /** The race's cars in their grid slots: the players' and, with AI on and fewer than 6 cars, AI
   * racers up to 6 (aiRacers). The host's browser drives the AI racers. Everyone gets a random slot. */
  #deal(room) {
    const cars = room.players.map((p) => ({ id: p.id, name: p.name, choice: { ...p.choice }, ai: false, owner: p.id }));
    if (room.ai) for (const car of this.#aiRacers(room, cars.length)) cars.push({ ...car, owner: room.host });
    const grid = shuffle(cars).map((car, slot) => ({ slot, ...car }));
    return { track: room.track, laps: this.trackLaps.get(room.track) ?? LAPS, host: room.host, grid };
  }

  /** AI racers to fill a race of `players` players up to 6 cars: the drivers no player has, in a
   * random order, each in its own paint (garage.json aiPaint), in the AI cars (garage.json aiCars)
   * shuffled, no two the same while there are enough. */
  #aiRacers(room, players) {
    const racers = [];
    const taken = new Set(room.players.map((player) => player.choice.driver));
    const drivers = shuffle(this.drivers.filter((driver) => !taken.has(driver.id)));
    const models = shuffle(this.aiCars);
    for (let i = 0; players + racers.length < AI_FILL && i < drivers.length; i++) {
      const driver = drivers[i];
      const car = models[i % models.length];
      const choice = { car, driver: driver.id, paint: driver.aiPaint ?? this.ownPaint.get(car) };
      racers.push({ id: `ai${i + 1}`, name: driver.name, choice, ai: true });
    }
    return racers;
  }

  /** A cup starts: its field is the players (their cars as chosen now, in the order they joined)
   * and, with AI on, AI racers up to 6 cars, the same ones all cup long. On the first grid the AI
   * racers are in front and the players behind (the game's GridPos: Opponents 0.., then Cars). */
  #newChamp(room, cup) {
    const champ = new Champ(cup);
    const players = room.players.map((p) => ({ id: p.id, name: p.name, choice: { ...p.choice }, ai: false }));
    const ai = room.ai ? this.#aiRacers(room, players.length) : [];
    champ.cars = [...ai, ...players];
    champ.aiGrid = ai.map((car) => car.id);
    champ.playerGrid = players.map((car) => car.id);
    for (const car of champ.cars) champ.points.set(car.id, 0);
    champ.standings = champ.cars.map((car) => car.id);
    return champ;
  }

  /** A cup's race: its track, and its field on the grid (the AI racers, then the players). */
  #dealCup(room) {
    const champ = room.champ;
    const byId = new Map(champ.cars.map((car) => [car.id, car]));
    const grid = [...champ.aiGrid, ...champ.playerGrid].filter((id) => byId.has(id)).map((id, slot) => {
      const car = byId.get(id);
      return { slot, id, name: car.name, choice: { ...car.choice }, ai: car.ai, owner: car.ai ? room.host : id };
    });
    const cup = { id: champ.cup.id, name: champ.cup.name, event: champ.event + 1, events: champ.cup.events.length };
    return { track: champ.cup.events[champ.event], laps: champ.cup.laps, host: room.host, grid, cup };
  }

  /** A cup's next race, once every player has pressed Continue on the standings (or NEXT_WAIT
   * is up): each group on the grid moves back a place, its last to its front (the game's
   * GridPos + 1 mod the group's size, 0x1401b0390). */
  #nextRace(room) {
    const champ = room.champ;
    if (this.rooms.get(room.code) !== room || room.phase !== 'results' || !champ) return;
    clearTimeout(champ.nextTimer);
    champ.waiting.clear();
    champ.nextAt = null;
    champ.event++;
    for (const group of [champ.aiGrid, champ.playerGrid]) if (group.length > 1) group.unshift(group.pop());
    this.#startRace(room);
  }

  /** next: this player is done with the cup race's standings. */
  #next(client) {
    const room = client.room;
    const champ = room?.champ;
    if (!champ || room.phase !== 'results' || !champ.waiting.has(client.id)) return;
    champ.waiting.delete(client.id);
    if (!champ.waiting.size) this.#nextRace(room);
    else this.#sendRoom(room);
  }

  #loaded(client) {
    const room = client.room;
    if (!room || room.phase !== 'loading') return;
    room.loaded.add(client.id);
    this.#checkLoaded(room);
  }

  /** Every player's browser has loaded the race (one whose connection dropped holds nobody up):
   * the countdown. Half of them have: the others have LATE_WAIT more at most, then the race
   * starts without them (they join it as they load). The room says who is still loading. */
  #checkLoaded(room) {
    if (room.phase !== 'loading') return;
    const here = room.players.filter((player) => !player.away);
    const loaded = here.filter((player) => room.loaded.has(player.id)).length;
    if (loaded === here.length) return this.#go(room);
    if (!room.lateTimer && loaded * 2 >= here.length) {
      room.lateTimer = setTimeout(safely('late wait', () => this.#go(room)), this.lateWait);
      room.loadEnds = Math.min(room.loadEnds ?? Infinity, Date.now() + this.lateWait);
    }
    this.#sendRoom(room);
  }

  /** Every browser has loaded the race (or LOAD_WAIT is up): the countdown starts GO_DELAY from
   * now on the server's clock ("Go!!" 5 s later), the same moment in every browser. */
  #go(room) {
    if (this.rooms.get(room.code) !== room || room.phase !== 'loading') return;
    room.stopTimers();
    room.phase = 'racing';
    room.startAt = Date.now() + GO_DELAY;
    this.#sendAll(room, { t: 'go', startAt: room.startAt });
    this.#sendRoom(room);
  }

  /** Whether this browser drives that car: its own, and the AI racers if it is the host's. */
  #drives(room, client, id) {
    const car = room.cars.get(id);
    return car !== undefined && (car.ai ? room.host === client.id : car.id === client.id);
  }

  /** A browser's cars now: passed on to the others; each car's distance along the track (its s)
   * is kept for the results, if the entries are { id, s, ... } and the sender drives that car.
   * After the race (the room in its lobby again) the racers' browsers still show it until their
   * players leave the results: their states still go to each other, not to who joined since. */
  #state(client, msg, data) {
    const room = client.room;
    if (!room?.race) return;                          // no race yet
    if (!Number.isFinite(msg.time) || msg.cars === undefined) return this.#ignore(client, 'state without time or cars');
    if (this.#stale(room, client)) return;
    const after = room.phase === 'lobby' || room.phase === 'results';
    if (after && !room.racing(client)) return;
    if (Array.isArray(msg.cars) && !after) {
      for (const car of msg.cars) {
        if (typeof car?.id === 'string' && Number.isFinite(car.s) && this.#drives(room, client, car.id)) room.distance.set(car.id, car.s);
      }
    }
    this.#relay(room, client, data, true, after);
  }

  /** Something that happened in the race (opaque to the server), passed on to the others (after
   * the race, a racer's go to the other racers only, as its states). A finish { e: 'finish', car,
   * time } counts only from the browser driving the car, only once, and only in the race (after
   * the results it is just passed on). */
  #event(client, msg, data) {
    const room = client.room;
    if (!room) return;
    if (typeof msg.e !== 'string' || !msg.e || msg.e.length > 32) return this.#ignore(client, 'event without e');
    if (this.#stale(room, client)) return;
    const after = (room.phase === 'lobby' || room.phase === 'results') && room.racing(client);
    let finished = false;
    if (msg.e === 'finish') {
      if (!room.race || room.phase === 'loading') return this.#ignore(client, 'finish before the race');
      if (typeof msg.car !== 'string' || !Number.isFinite(msg.time) || msg.time < 0) return this.#ignore(client, 'finish without car or time');
      if (!this.#drives(room, client, msg.car)) return this.#ignore(client, 'finish for a car it does not drive');
      if (room.finishes.has(msg.car)) return;          // it has finished already
      if (room.phase === 'racing') {
        room.finishes.set(msg.car, { time: msg.time, order: room.finishes.size });
        finished = true;
      }
    }
    this.#relay(room, client, data, false, after);
    if (finished) this.#finished(room, msg.car);
  }

  /** While a new race loads, what a browser says before it has loaded it is about the one before
   * (a cup's last race, still on behind its results): dropped. */
  #stale(room, client) {
    return room.phase === 'loading' && !room.loaded.has(client.id);
  }

  #finished(room, id) {
    if (!room.cars.get(id).ai && !room.playerFinished) {
      // the first player home: the others have FINISH_WAIT to finish, counted down on their screens
      // (dnf { at }: the server ms their cars are out), then the results
      room.playerFinished = true;
      room.dnfAt = Date.now() + this.finishWait;
      this.#sendAll(room, { t: 'dnf', at: room.dnfAt });
      room.finishTimer = setTimeout(safely('finish wait', () => this.#results(room)), this.finishWait + POST_GAME_DELAY);
    }
    this.#checkFinished(room);
  }

  /** The results come POST_GAME_DELAY after every player's car has finished (the AI racers aren't
   * waited for). */
  #checkFinished(room) {
    if (room.allHome || !room.players.every((player) => room.finishes.has(player.id))) return;
    room.allHome = true;
    clearTimeout(room.finishTimer);
    room.finishTimer = setTimeout(safely('post game', () => this.#results(room)), POST_GAME_DELAY);
  }

  /** The results: the finished by their time (a player who finished and then left keeps the
   * place), then the cars still racing by how far along the track their last state had them (grid
   * order for those never heard of). A player who left before finishing is not in them.
   * With them the room is back in its lobby at once (nobody ready), open again: new players may
   * join while the racers look at their results. The race is kept for what the racers' browsers
   * still say about it, until a new one starts.
   * A cup's race: each car's points too, and the cup's standings (cupResults); between its races
   * the room waits in phase 'results', closed, for its players to go on. */
  #results(room) {
    if (this.rooms.get(room.code) !== room || room.phase !== 'racing') return;
    const out = room.dnfAt !== null && Date.now() >= room.dnfAt;     // the time was up: the cars still racing are out
    room.stopTimers();
    room.phase = 'lobby';
    for (const player of room.players) player.ready = false;
    const finish = (car) => room.finishes.get(car.id);
    const inRace = room.race.grid.filter((car) => car.ai || finish(car) || room.players.some((player) => player.id === car.id));
    const finished = inRace.filter(finish).sort((a, b) => finish(a).time - finish(b).time || finish(a).order - finish(b).order);
    const distance = (car) => room.distance.get(car.id) ?? -Infinity;
    const racing = inRace.filter((car) => !finish(car)).sort((a, b) => distance(b) - distance(a) || a.slot - b.slot);
    const results = [...finished, ...racing].map((car) => ({
      id: car.id, name: car.name, ai: car.ai, choice: car.choice, time: finish(car)?.time ?? null,
    }));
    log(`room ${room.code}: results, ${finished.length} of ${inRace.length} cars finished`);
    const champ = room.champ ? this.#cupResults(room, results, out) : undefined;
    const msg = champ ? { t: 'results', results, champ } : { t: 'results', results };
    room.results = { n: room.race.n, msg };
    this.#sendAll(room, msg);
    this.#sendRoom(room);
  }

  /** A cup race's points and standings, as the game's split screen scores them (0x1401708e0):
   * each car over the line gets PointsTable[place - 1]; a car out of time (DNF) none. The AI racers
   * still racing when the results come (every player home in time) get the points of their place
   * now: in the game they race on behind the results and score as they cross the line.
   * The standings are the game's sort of every frame (0x140170c60, stable, by points): from the
   * field's order (AI racers, then players) by the points before the race, each car moves up past
   * those with fewer points as it scores, so equal points keep whoever got there first.
   * Then the room waits for the next race (phase 'results'), or after the last one the cup is over
   * and the room is in its lobby again. Returns the results' champ. */
  #cupResults(room, results, out) {
    const champ = room.champ;
    const inCup = new Set(champ.cars.map((car) => car.id));
    results.forEach((row, i) => {
      row.dnf = row.time === null && out;
      row.points = row.dnf ? 0 : this.points[i] ?? 0;
    });
    const points = champ.points;
    const order = champ.cars.map((car) => car.id).sort((a, b) => points.get(b) - points.get(a));
    champ.gained = new Map(champ.cars.map((car) => [car.id, 0]));
    for (const row of results) {
      if (!inCup.has(row.id) || !row.points) continue;
      const total = points.get(row.id) + row.points;
      points.set(row.id, total);
      champ.gained.set(row.id, row.points);
      let i = order.indexOf(row.id);
      order.splice(i, 1);
      while (i > 0 && points.get(order[i - 1]) < total) i--;
      order.splice(i, 0, row.id);
    }
    champ.standings = order;
    const cup = champ.cup;
    const final = champ.event + 1 >= cup.events.length;
    const info = {
      id: cup.id, name: cup.name, event: champ.event + 1, events: cup.events.length, track: cup.events[champ.event],
      next: final ? null : cup.events[champ.event + 1], final, standings: champ.table(), nextAt: null,
    };
    if (final) {
      log(`room ${room.code}: the ${cup.name} is over, won by ${info.standings[0]?.name ?? 'nobody'}`);
      room.endChamp();
      return info;
    }
    room.phase = 'results';
    champ.waiting = new Set(room.players.map((player) => player.id));
    champ.nextAt = info.nextAt = Date.now() + this.nextWait;
    champ.nextTimer = setTimeout(safely('next race', () => this.#nextRace(room)), this.nextWait);
    return info;
  }

  /** After the results the room is in its lobby already: nothing to do (back is still accepted). */
  #back() {}

  /** Tests (NET_EMU_CONTROL=1 only): emu { latency, jitter, loss, rto } sets this browser's own
   * emulated network (server/net-emulation.js; all zero: a clean one). Answered with emu { link }. */
  #emu(client, msg) {
    if (!this.emulation?.control) return this.#ignore(client, 'emu without NET_EMU_CONTROL');
    const config = parseLink(msg);
    client.link ??= new Link(null);
    this.#send(client, { t: 'emu', link: config });      // (before the change: this answer isn't held back by it)
    client.link.set(config);
  }

  // ---- workers (see the top) ----------------------------------------------------------------------

  /** A message from server/workers.js (server/online-worker.js passes them on), with a socket:
   *   conn { req, head } + socket       a new connection on /net (its WebSocket handshake to do)
   *   move { client, pending, head } + socket   a browser coming over from another worker (#hand)
   *   rooms { worker, rooms }           another worker's public rooms (none: it stopped)
   *   online { count }                  the players online on every worker */
  receive(msg, socket) {
    switch (msg?.t) {
      case 'conn':
        if (!socket) return;
        this.upgrade({ method: msg.req.method, url: msg.req.url, headers: msg.req.headers, socket }, socket, Buffer.from(msg.head, 'base64'));
        return;
      case 'move':
        if (!socket) return;
        this.#adopt(msg, socket);
        return;
      case 'rooms':
        if (msg.rooms?.length) this.remoteRooms.set(msg.worker, msg.rooms);
        else this.remoteRooms.delete(msg.worker);
        this.#listStale();
        return;
      case 'online':
        this.globalOnline = msg.count;
        this.#onlineChanged();
        return;
      default:
        log(`unknown message from the workers' process: ${JSON.stringify(msg)?.slice(0, 60)}`);
    }
  }

  /** The browser joins a room another worker has: it leaves everything here (its room, the room
   * list, its WebRTC lane, the counts), and what it says from now on waits for the other worker
   * (the join first), until its connection is handed over (#hand). */
  #moveTo(client, to, msg) {
    this.#leaveRoom(client);
    this.watchers.delete(client);
    this.presence.delete(client);
    this.lanes.close(client);
    this.#forget(client);
    clearTimeout(client.helloTimer);
    client.moving = { to, pending: [[Buffer.from(JSON.stringify(msg)), false]], since: Date.now() };
    setImmediate(safely('move', () => this.#hand(client)));
  }

  /** Hands a moving browser's connection to the other worker, once its WebSocket is between two
   * messages and has sent everything (else soon again): the socket stops reading here (what it
   * hasn't read yet waits in the system for the other worker), what it had read is read into the
   * WebSocket (its messages join the waiting ones) and the start of a next one, if any, goes over
   * as it is (head). ws's own listeners come off the socket, which goes over without closing. */
  #hand(client) {
    const ws = client.ws;
    const socket = ws._socket;
    const receiver = ws._receiver;
    const fail = (why) => {
      log(`${client.id} could not move to worker ${client.moving.to}: ${why}`);
      client.moving = null;
      client.gone = true;
      try { ws.terminate(); } catch { /* closed */ }
    };
    if (!socket || socket.destroyed || ws.readyState !== WebSocket.OPEN) return fail('its connection closed');
    if (Date.now() - client.moving.since > MOVE_WAIT) return fail('its connection stayed busy');
    socket.pause();
    while (socket.read() !== null);  // (read() hands each chunk to ws's 'data' listener: the receiver)
    holdReads(socket);
    const settled = receiver._state === GET_INFO && !receiver._fragments.length && !receiver._writableState.length;
    if (!settled || socket.writableLength || ws._sender._bufferedBytes) {
      socket.resume();               // (reading again: it may be in the middle of a message)
      setTimeout(safely('move', () => this.#hand(client)), 5);
      return;
    }
    const head = Buffer.concat(receiver._buffers);
    ws.removeAllListeners();
    receiver.removeAllListeners();
    for (const event of ['data', 'end', 'close', 'error', 'drain', 'timeout']) socket.removeAllListeners(event);
    socket.on('error', () => {});
    const { to, pending } = client.moving;
    const state = {
      id: client.id, address: client.address, said: client.said, tab: client.tab, helloName: client.helloName,
      presence: client.presence, token: client.token, tracks: client.tracks ? [...client.tracks] : null, outdated: client.outdated,
      app: client.app,
    };
    log(`${client.id} moves to worker ${to}`);
    this.bus.send({
      t: 'move', to, client: state, head: head.toString('base64'),
      pending: pending.map(([data, isBinary]) => [Buffer.from(data).toString('base64'), isBinary]),
    }, socket);
  }

  /** A browser moving in from another worker (#hand): its WebSocket picks up where the other left
   * off, on the same socket, and what it said in the meantime is heard first (a join, mostly). */
  #adopt(msg, socket) {
    socket.on('error', () => {});
    const options = this.sockets.options;
    const ws = new WebSocket(null, undefined, options);
    ws.setSocket(socket, Buffer.from(msg.head, 'base64'), {
      allowSynchronousEvents: options.allowSynchronousEvents,
      maxBufferedChunks: options.maxBufferedChunks,
      maxFragments: options.maxFragments,
      maxPayload: options.maxPayload,
      skipUTF8Validation: options.skipUTF8Validation,
    });
    const state = msg.client;
    const client = this.#enter(new Client(state.id, ws, state.address));
    client.said = state.said !== false;      // (a player coming back moves over before its hello)
    if (!client.said) {
      client.helloTimer = setTimeout(safely('hello wait', () => {
        if (!client.said) this.#hangUp(client, 1008, 'no hello');
      }), HELLO_WAIT);
    }
    client.helloName = state.helloName;
    client.tracks = Array.isArray(state.tracks) ? new Set(state.tracks) : null;
    client.outdated = state.outdated === true;
    client.app = typeof state.app === 'string' ? state.app : null;
    client.token = typeof state.token === 'string' ? state.token : null;
    client.tab = state.tab;
    if (client.tab) this.#tabCame(client.tab);
    if (state.presence) {
      client.presence = true;
      this.presence.add(client);
    }
    const pending = msg.pending.map(([data, isBinary]) => [Buffer.from(data, 'base64'), isBinary]);
    for (const [data, isBinary] of pending) this.#message(client, data, isBinary);   // (moving on: queued again)
  }

  // ---- the room list -------------------------------------------------------------------------------
  // The public rooms, open ones first, then the fuller, then the newer; 50 at most. The list is
  // made again at most every LIST_EVERY (only if a public room changed) and goes to every browser
  // watching that doesn't have it yet, at most one every LIST_EVERY each, as one JSON text for all.

  /** rooms { watch }: the list now (as soon as it may have one), then on every change. */
  #watch(client, msg) {
    if (typeof msg.watch !== 'boolean') return this.#ignore(client, 'rooms without watch');
    if (!msg.watch) {
      this.watchers.delete(client);
      return;
    }
    this.watchers.add(client);
    client.listVersion = -1;         // it gets the list now, even if it had it
    const now = Date.now();
    if (now - client.listSentAt >= LIST_EVERY && !this.listStale && this.listData) return this.#sendList(client, now);
    this.#scheduleList(client.listSentAt + LIST_EVERY);
  }

  /** A public room here changed (or appeared, or went): the list is made again at the next round,
   * and the other workers hear of it. */
  #listChanged() {
    this.#reportRooms();
    this.#listStale();
  }

  /** The list must be made again (a room here, or another worker's, changed). */
  #listStale() {
    this.listStale = true;
    if (this.watchers.size) this.#scheduleList(this.listMadeAt + LIST_EVERY);
  }

  /** This worker's public rooms to the others (server/workers.js passes them on), at most every
   * REPORT_EVERY. */
  #reportRooms() {
    if (!this.bus || this.reportTimer) return;
    this.reportTimer = setTimeout(safely('room report', () => {
      this.reportTimer = null;
      this.reportedAt = Date.now();
      this.bus.send({ t: 'rooms', rooms: this.#publicRooms(false) });
    }), Math.max(0, this.reportedAt + REPORT_EVERY - Date.now()));
    this.reportTimer.unref?.();
  }

  /** The next round at the time given (server ms; at once if it has passed), unless one comes sooner. */
  #scheduleList(at) {
    if (this.listTimer && this.listDue <= at) return;
    clearTimeout(this.listTimer);
    this.listDue = at;
    this.listTimer = setTimeout(safely('room list', () => this.#flushList()), Math.max(0, at - Date.now()));
  }

  /** A round: the list made again if a public room changed (at most every LIST_EVERY), then sent
   * to every watcher that doesn't have it (one that got one less than LIST_EVERY ago: later). */
  #flushList() {
    clearTimeout(this.listTimer);
    this.listTimer = null;
    this.listDue = Infinity;
    if (!this.watchers.size) return;
    const now = Date.now();
    if (this.listStale || !this.listData) {
      if (now - this.listMadeAt < LIST_EVERY) return this.#scheduleList(this.listMadeAt + LIST_EVERY);
      const data = Buffer.from(JSON.stringify({ t: 'rooms', rooms: this.#publicRooms() }));
      if (!this.listData || !data.equals(this.listData)) {
        this.listData = data;
        this.listVersion++;
      }
      this.listStale = false;
      this.listMadeAt = now;
    }
    let next = Infinity;
    for (const client of this.watchers) {
      if (client.listVersion === this.listVersion) continue;
      const due = client.listSentAt + LIST_EVERY;
      if (due <= now) this.#sendList(client, now);
      else next = Math.min(next, due);
    }
    if (next < Infinity) this.#scheduleList(next);
  }

  #sendList(client, now) {
    this.#write(client, this.listData);
    client.listVersion = this.listVersion;
    client.listSentAt = now;
  }

  /** The public rooms as the list shows them: this worker's, and (all) the other workers' too. */
  #publicRooms(all = true) {
    const rooms = [];
    for (const room of this.rooms.values()) if (room.public) rooms.push(room.entry());
    if (all) for (const entries of this.remoteRooms.values()) rooms.push(...entries);
    rooms.sort((a, b) => b.open - a.open || b.players - a.players || b.created - a.created
      || (a.code < b.code ? -1 : 1));
    return rooms.slice(0, LIST_MAX);
  }
}
