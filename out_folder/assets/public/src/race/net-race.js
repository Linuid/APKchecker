// An online race (src/net/client.js; the server relays what every browser says to the others).
// Every browser drives its own car on the game's physics, and the host's browser the AI racers
// too; 30 times a second each tells the others where its cars are and how they are driven, on the
// fast lane (net.sendFast: WebRTC when it is up, else the WebSocket), packed small
// (net/car-state.js).
//
// The other browsers' cars run here on the same physics as this browser's own (physics/car.js
// setRemote, mode 'sim'), driven with the throttle and steering their own browsers drive them
// with: between states they drive on as a car does (along the ground, round the bends, bouncing
// off this browser's cars and being bounced), so they move as smoothly as the AI racers, where
// they are now (not in the past), and a hit or a bump lands where they are drawn. Each state that
// comes in is compared with where this copy was at that state's time (its poses are kept for a
// while), and the copy is moved by the difference, carried on to now with the difference in its
// velocity (correct): the body at once, the drawn car fading over to it (its offset) so a
// correction never shows as a jump. Only a car put somewhere else (put back on the track, the
// Alien's swap: the count of its moves, k, went up) or one far off is put there at once. A car
// thrown by a crash or spun on the spot (the tornado, the wrestler), every car before the start
// (on the grid each browser revs and holds its own cars: driven here too, a copy's own revs and
// hold fought the corrections, and it shook and lifted), and every car while tests
// run the race faster than its clock, follows its states instead (mode 'follow', kinematic): a
// little in the past, so there is a state either side to go between (positions along their
// velocities, turns slerped): as far back as the states take to come (their age) plus their jitter
// and the gap between two, its playback a little faster or slower to keep that distance (after a
// stall it catches up smoothly) and never more than FOLLOW_AHEAD past the newest state (a stall:
// it waits there). A slow phone runs only as many copies on their physics as its physics budget
// allows, the nearest; the others coast (mode 'coast', kinematic: their newest state carried on to
// now, each new state faded in), the way glide() carries a car: along its arc, the turn easing
// off, on the ground if it was on it (its height off it kept), falling if it was flying, for
// COAST_HORIZON at most. (Carried on in a straight line, as they were, they flew off every hill and
// bend on a mobile link: measured, a car drawn over 0.5 m above the road a tenth of the time.)
// A frame too long for the physics (it loses time) carries the copies on by the time lost.
// The countdown starts on the server's clock, so every browser starts together; each browser says
// when its cars finish. Once the first player is home the server says when the time is up for the
// rest (the game's split screen: 20 s), and each browser counts it down for its player and puts
// its cars still racing then out (DNF). The server's results come with every player's name. A player who
// leaves takes their car out of the race; if it was the host, the new host's browser drives the AI
// racers on from where they are. Twice a second each browser also tells the server how far round
// its cars are (a JSON state of { id, s }: its results order the cars still racing by it).
// The power-ups: each browser says what its own cars get (effects/car-effects.js): every effect
// applied to one, with the car it went for and its random numbers, and its end; the crates they
// take; the shots that hit them; their being put back; the Alien's swap to the other car's
// browser. The others play these as they come. Each browser works out what its own cars run
// into, and also what its own shots and smashing cars hit on its screen (fair hits: the shooter's
// screen counts): it tells the hit car's browser ('hit', with the server time and where the car
// was), which applies it to its car if it is believable (recent, the car about there then, not
// put back since, not hit by that shot already). No browser applies anything to another's car.
import { attachment } from './space.js';
import * as wire from '../net/car-state.js';

const SEND_EVERY = 1 / 30;          // s: 30 states a second
const DISTANCE_EVERY = 0.5;         // s: the cars' distances along the track to the server (its results)
const HISTORY = 1.5;                // s of a copy's poses kept, to compare a late state with
const SNAP = 40;                    // m: a copy this far off is put there (a jump), not faded over
const FADE_FAR = 8;                 // m: a car this far from its states when driven here again is put there
const STEER_AHEAD = 0.08;           // s: a copy's steering carried on its way at most this far ahead
// what runs on its physics here (the rest coasts: kinematic, carried on from its newest state): the
// copies nearest this browser's car, as many as its physics budget allows (all on a computer; a
// phone's CPU may take fewer)
const PHYSICS_BUDGET = 6;           // ms a frame for the physics (GUESS: a mid-range phone's share of a 30 fps frame)
const MAX_SIM = 9;
const STALE = 250;                  // ms without a state: a copy runs on its physics, whatever the budget
const HORIZON = 1000;               // ms a state is carried on to now at most (when no pose was kept for it)
const OFFSET_TIME = 0.12;           // s: a correction fades out of the drawn car about this fast...
const OFFSET_TIME_MAX = 0.5;        // s: ...up to this on a jittery link or for a big correction
const OFFSET_PER_M = 0.05;          // s more a metre of offset (GUESS: tuned on the measurements)
// following (a crash, a spin): drawn this far behind the newest states, as they come late
const FOLLOW_MIN = 40;              // ms
const FOLLOW_MAX = 600;             // ms
const EXTRAPOLATE = 250;            // ms a followed car is drawn moving on past its last state
const FOLLOW_AHEAD = 120;           // ms past its newest state a followed car's playback goes at most (then it waits)
const CATCH_UP = 0.35;              // a followed car's playback runs this much faster (or slower) at most to keep its distance
// coasting (glide): carried on this long at most; on the ground below this height off it (its
// centre of mass; higher: flying); its turn easing off this fast
const COAST_HORIZON = 500;          // ms
const GROUNDED = 1.4;               // m
const TRUST = 2.5;                  // m: the ground probe believed up to this below the height carried on (then eased off over a metre)
const YAW_EASE = 0.3;               // s
const JUMP = 15;                    // m between two states beyond what it could drive: put somewhere else
const TELEPORT = 2;                 // m in a physics step (180 m/s): put somewhere else
const PASS = 500;                   // ms a car put somewhere else passes through this browser's cars at
                                    // least, and then until it is clear of them
// fair hits: what hits on the shooter's screen counts if it is believable
const HIT_LAG = 700;                // ms: a hit this old (server time) is too late
const HIT_REACH = 6;                // m: the hit car within this of where the shooter saw it (plus its
const HIT_REACH_TIME = 0.2;         // speed times this)
const TOUCH_EVERY = 0.5;            // s between two smash claims on the same car
const { CRASHED, HIDDEN, GHOST, BOOST, SLIDE, SLIDE_LEFT, SPIN, BRAKE } = wire;

/** The poses a car had, by time (server ms): a ring of { t, p, q, v, w }. */
class History {
  constructor(size) {
    this.size = size;
    this.d = new Float64Array(size * 14);
    this.count = 0;
    this.head = 0;                  // the next to write
  }

  clear() {
    this.count = 0;
  }

  push(t, p, q, v, w) {
    const o = this.head * 14;
    const d = this.d;
    d[o] = t;
    d[o + 1] = p[0]; d[o + 2] = p[1]; d[o + 3] = p[2];
    d[o + 4] = q[0]; d[o + 5] = q[1]; d[o + 6] = q[2]; d[o + 7] = q[3];
    d[o + 8] = v[0]; d[o + 9] = v[1]; d[o + 10] = v[2];
    d[o + 11] = w[0]; d[o + 12] = w[1]; d[o + 13] = w[2];
    this.head = (this.head + 1) % this.size;
    this.count = Math.min(this.count + 1, this.size);
  }

  /** Entry i's offset in d (0: the oldest). */
  #at(i) {
    return ((this.head - this.count + i + this.size) % this.size) * 14;
  }

  get newest() {
    return this.count ? this.d[this.#at(this.count - 1)] : null;
  }

  /** The pose at time t, between the two kept either side (out: { p, q, v, w }), or null when t is
   * before the oldest. After the newest (a state from a moment this browser's physics hasn't got
   * to yet: the clocks are a frame apart): the newest moved on along its velocities. */
  sample(t, out) {
    if (!this.count) return null;
    const d = this.d;
    if (t < d[this.#at(0)]) return null;
    let lo = 0;
    let hi = this.count - 1;
    if (t >= d[this.#at(hi)]) {
      const o = this.#at(hi);
      this.#copy(o, out);
      const e = Math.min(t - d[o], 100) / 1000;
      for (let k = 0; k < 3; k++) out.p[k] += out.v[k] * e;
      turn([...out.q], out.w, e, out.q);
      return out;
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (d[this.#at(mid)] <= t) lo = mid;
      else hi = mid;
    }
    const a = this.#at(lo);
    const b = this.#at(hi);
    const u = (t - d[a]) / Math.max(1e-6, d[b] - d[a]);
    for (let k = 0; k < 3; k++) {
      out.p[k] = d[a + 1 + k] + (d[b + 1 + k] - d[a + 1 + k]) * u;
      out.v[k] = d[a + 8 + k] + (d[b + 8 + k] - d[a + 8 + k]) * u;
      out.w[k] = d[a + 11 + k] + (d[b + 11 + k] - d[a + 11 + k]) * u;
    }
    slerp([d[a + 4], d[a + 5], d[a + 6], d[a + 7]], [d[b + 4], d[b + 5], d[b + 6], d[b + 7]], u, out.q);
    return out;
  }

  #copy(o, out) {
    const d = this.d;
    for (let k = 0; k < 3; k++) {
      out.p[k] = d[o + 1 + k];
      out.v[k] = d[o + 8 + k];
      out.w[k] = d[o + 11 + k];
    }
    for (let k = 0; k < 4; k++) out.q[k] = d[o + 4 + k];
    return out;
  }

  /** The poses from time `from` on moved as the car was corrected at time `base`: by dp plus dv
   * for the time since `base` (before it: less), turned by dq (and dw for that time), their
   * velocities changed by dv and dw. */
  shift(from, base, dp, dq, dv, dw) {
    const d = this.d;
    const q = [0, 0, 0, 1];
    const r = [0, 0, 0, 1];
    for (let i = this.count - 1; i >= 0; i--) {
      const o = this.#at(i);
      if (d[o] < from) break;
      const e = (d[o] - base) / 1000;
      for (let k = 0; k < 3; k++) {
        d[o + 1 + k] += dp[k] + dv[k] * e;
        d[o + 8 + k] += dv[k];
        d[o + 11 + k] += dw[k];
      }
      rotation(dw, e, r);
      mul(r, dq, r);
      for (let k = 0; k < 4; k++) q[k] = d[o + 4 + k];
      mul(r, q, q);
      normalize(q);
      for (let k = 0; k < 4; k++) d[o + 4 + k] = q[k];
    }
  }
}

/** Another browser's car here: its states, the inputs its copy is driven with, how it is drawn. */
export class RemoteCar {
  constructor() {
    this.mode = 'sim';              // physics/car.js: 'sim' (driven here, corrected) or 'follow'
    this.states = [];               // { t (server ms), p (centre of mass), q, v, w, k, ... }, oldest first
    this.latest = null;             // the newest state
    this.pending = null;            // the newest state not yet used to correct the copy
    this.applied = -Infinity;       // the time of the state it was last corrected with
    this.history = new History(Math.ceil(HISTORY * 90) + 8);
    this.input = { throttle: 0, steering: 0, slide: false };
    this.slideDir = 0;              // its power slide's way (-1 left, 1 right) or 0
    this.time = null;               // following: the playback time, server ms
    this.delay = 100;               // following: ms behind the newest states (their jitter)
    this.steering = 0;
    this.rpm = undefined;
    this.throttle = undefined;
    this.gear = undefined;
    this.flags = 0;
    this.s = null;
    this.slide = false;             // power sliding (wheel-effects.js: its sparks)
    this.wheelSlip = undefined;     // the tyres sliding, a bit each (wheel-effects.js: their tracks)
    this.minK = 0;                  // states from before it was last moved from here (warp) don't count
    this.movedAt = null;            // the time it was last put somewhere else
    this.onMoved = null;            // () => it was put somewhere else just now
    this.last = null;
    this.lastK = null;
    this.out = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], k: 0, jump: false };
    // how its states come: their age when they come (ms, mean) and its jitter (mean deviation)
    this.age = null;
    this.jitter = 0;
    this.ground = null;             // (x, y, z) => the ground's height under a point, or null (coasting)
  }

  /** A state from its browser (t: server ms; arrival: the server ms it came). False: dropped (late,
   * repeated or from before it was moved here). */
  push(state, arrival) {
    if ((state.k ?? 0) < this.minK && (this.minK - (state.k ?? 0)) < 128) return false;
    const last = this.states[this.states.length - 1];
    if (last && state.t <= last.t) return false;       // late (overtaken) or repeated
    const age = arrival - state.t;
    if (this.age === null) this.age = age;
    else {
      this.jitter += (Math.abs(age - this.age) - this.jitter) / 16;     // RFC 3550's jitter
      this.age += (age - this.age) / 16;
    }
    this.states.push(state);
    if (this.states.length > 40) this.states.shift();
    this.latest = state;
    this.pending = state;
    // what it is doing, as its browser has it; how fast its steering is moving (it eases, as the
    // game's input and AI ease it: carried on a little, see NetRace #steer)
    const before = this.states[this.states.length - 2];
    const gap = before ? (state.t - before.t) / 1000 : 0;
    this.steerRate = gap > 0.01 && gap < 0.15 ? (state.steering - before.steering) / gap : 0;
    // how its vertical speed is changing (over a crest, through a dip, in the air): for coasting
    // (up only a little: a ramp's curve ends at its lip, a car doesn't go on rising)
    if (gap > 0.01 && gap < 0.25) state.az = Math.max(-20, Math.min(4, (state.v[2] - before.v[2]) / gap));
    this.flags = state.flags;
    this.steering = state.steering;
    this.input.steering = state.steering;
    this.input.throttle = state.throttle;
    this.slideDir = state.flags & SLIDE ? (state.flags & SLIDE_LEFT ? -1 : 1) : 0;
    this.slide = (state.flags & SLIDE) !== 0;
    this.wheelSlip = state.slip;
    this.rpm = state.rpm;
    this.gear = state.gear;
    this.throttle = Math.max(0, state.throttle);
    this.s = state.s ?? this.s;
    return true;
  }

  /** Following: how far behind now it should be drawn: the states' age (they come that late),
   * their jitter and the gap between two, so a state is always there to go to. */
  followTarget() {
    return Math.min(FOLLOW_MAX, Math.max(FOLLOW_MIN, Math.max(0, this.age ?? 0) + 1000 / 30 + 3 * this.jitter + 10));
  }

  /** Following: how far behind now it is drawn (followTarget), eased. */
  followDelay(dt) {
    const want = this.followTarget();
    const step = (want > this.delay ? 200 : 30) * dt;          // ms a second: on quickly, off slowly
    this.delay += Math.max(-step, Math.min(step, want - this.delay));
    return this.delay;
  }

  /** Drawn at `pose` ({ p (centre of mass), q, v, w }) from time t (server ms) on: this browser
   * moved it (the Alien's swap); its own browser's states count again once they say it moved (their
   * count of moves, k, goes up). */
  warp(pose, t) {
    const k = ((this.states[this.states.length - 1]?.k ?? 0) + 1) & 255;
    this.minK = k;
    const state = { ...this.latest, t, p: [...pose.p], q: [...pose.q], v: [...pose.v], w: [...pose.w], k };
    this.states = [state];
    this.latest = state;
    this.pending = null;
    this.applied = t;
    this.history.clear();
    this.time = t;
  }

  /** Coasting: where its newest state, carried on to time t (server ms) as glide() carries a car,
   * puts it (into out). */
  coast(t) {
    const S = this.latest;
    const T = glide(S, Math.min(COAST_HORIZON, Math.max(0, t - S.t)), this.ground);
    const out = this.out;
    for (let i = 0; i < 3; i++) {
      out.p[i] = T.p[i];
      out.v[i] = T.v[i];
      out.w[i] = T.w[i];
    }
    for (let i = 0; i < 4; i++) out.q[i] = T.q[i];
    out.k = S.k ?? 0;
    return out;
  }

  /** Following (or coasting): the pose for the next physics step, h seconds on. */
  next(h) {
    if (this.time === null || !this.states.length) return null;
    this.time += h * 1000 * (this.scale ?? 1) * (this.mode === 'follow' ? this.rate ?? 1 : 1);
    if (this.mode === 'follow') this.time = Math.min(this.time, this.latest.t + FOLLOW_AHEAD);
    const pose = this.mode === 'coast' ? this.coast(this.time) : this.sample(this.time);
    const last = (this.last ??= [...pose.p]);
    // put somewhere else: its states' count of moves went up (or it went further than it drives)
    pose.jump = (this.lastK !== null && pose.k !== this.lastK)
      || Math.hypot(pose.p[0] - last[0], pose.p[1] - last[1], pose.p[2] - last[2]) > TELEPORT;
    if (pose.jump) {
      this.movedAt = this.time;
      this.onMoved?.();
    }
    last[0] = pose.p[0]; last[1] = pose.p[1]; last[2] = pose.p[2];
    this.lastK = pose.k;
    return pose;
  }

  /** Where the car was at time t (server ms): between the states either side, or moving on from
   * the last one for a little while. */
  sample(t) {
    const list = this.states;
    const out = this.out;
    const last = list[list.length - 1];
    if (t >= last.t) {
      const e = Math.min(t - last.t, EXTRAPOLATE) / 1000;
      for (let i = 0; i < 3; i++) {
        out.p[i] = last.p[i] + last.v[i] * e;
        out.v[i] = last.v[i];
        out.w[i] = last.w[i];
      }
      turn(last.q, last.w, e, out.q);
      out.k = last.k ?? 0;
      return out;
    }
    if (t <= list[0].t) return copy(list[0], out);      // before the first state there is
    let i = list.length - 2;
    while (i > 0 && list[i].t > t) i--;
    const a = list[i];
    const b = list[i + 1];
    const d = (b.t - a.t) / 1000;
    const u = (t - a.t) / (b.t - a.t);
    // put back (or swapped): where it was until the moment it is somewhere else
    const reach = JUMP + 2 * d * Math.max(Math.hypot(...a.v), Math.hypot(...b.v));      // a gap in its states is driven over
    const jumped = (a.k ?? 0) !== (b.k ?? 0) || Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]) > reach;
    if (jumped) return copy(a, out);
    out.k = a.k ?? 0;
    // Hermite between the two positions along their velocities
    const u2 = u * u; const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1; const h10 = u3 - 2 * u2 + u; const h01 = -2 * u3 + 3 * u2; const h11 = u3 - u2;
    for (let k = 0; k < 3; k++) {
      out.p[k] = h00 * a.p[k] + h10 * d * a.v[k] + h01 * b.p[k] + h11 * d * b.v[k];
      out.v[k] = a.v[k] + (b.v[k] - a.v[k]) * u;
      out.w[k] = a.w[k] + (b.w[k] - a.w[k]) * u;
    }
    slerp(a.q, b.q, u, out.q);
    return out;
  }
}

/** The race's side of an online race: the cars this browser drives and the others'. */
export class NetRace {
  /** race: the Race; net: its NetClient; info: the server's race ({ track, laps, host, grid }). */
  constructor(race, net, info) {
    this.race = race;
    this.net = net;
    this.info = info;
    this.host = info.host;
    this.byId = new Map();          // car id -> racer
    this.bySlot = new Map();        // grid slot -> car id (the fast lane names cars by their slot)
    info.grid.forEach((entry, i) => this.bySlot.set(entry.slot ?? i, entry.id));
    this.slotOf = new Map([...this.bySlot].map(([slot, id]) => [id, slot]));
    // the server's 'go' (server ms the countdown starts at) and results, once they come (they may
    // have come while this browser was still getting to the race)
    this.startAt = info.startAt ?? net.race?.startAt ?? null;
    this.results = info.results ?? net.race?.results ?? null;
    // the first player is home: the server ms the cars still racing are out (DNF), or null
    this.dnfAt = info.dnfAt ?? net.race?.dnfAt ?? null;
    this.sendTime = 0;
    this.distanceTime = 0;
    this.seq = 0;
    this.stepTime = null;           // server ms of the physics' current step (its own clock, kept to the server's)
    this.trend = true;              // copies' steering carried on its way (#steer)
    this.stepScale = 1;             // ms of the clock a physics ms stands for (above 1: a slow frame)
    this.frameAt = null;
    this.maxSim = MAX_SIM;          // copies on their physics at most (the physics budget)
    this.simNear = Infinity;        // m: only copies nearer than this run on their physics (tests)
    this.physicsMs = 0;             // ms a frame the physics takes here (eased)
    this.budgetAt = 0;
    this.queue = [];                // the other browsers' events, until the race's time gets to them
    this.shots = new Map();         // shot id -> { effect, time }: the shots the others fired (fair hits)
    this.claimed = new Set();       // "shot>car": a shot hit that car (said or heard; once each)
    this.touchClaims = new Map();   // "car>car" -> race clock of the last smash claim
    this.trails = new Map();        // racer -> History of where this browser's cars were (fair hits)
    this.senders = new Map();       // player id -> { seq, lost, late, packets }
    this.stats0 = { packets: 0, bytes: 0, sent: 0, corrections: 0, correction: 0, snaps: 0, horizon: 0, horizons: 0,
      hits: 0, refused: 0, dupes: 0, claims: 0, since: performance.now() };
    this.listeners = {
      go: (m) => { this.startAt = m.startAt; },
      dnf: (m) => { this.dnfAt = m.at; },
      fast: (m) => this.#fast(m),
      state: (m) => this.#state(m),
      event: (m) => this.#event(m),
      left: (m) => this.#left(m.id),
      host: (m) => this.#host(m.id),
      results: (results) => { this.results = results; },
    };
    for (const [type, fn] of Object.entries(this.listeners)) net.on(type, fn);
  }

  get id() {
    return this.net.id;
  }

  /** A car of the race by its id (null: none, or gone). */
  racer(id) {
    const racer = id ? this.byId.get(id) : null;
    return racer && !racer.gone ? racer : null;
  }

  /** Whether this browser drives the car (its own; the AI racers on the host's). */
  owns(racer) {
    return racer.owner === this.net.id;
  }

  /** A car of the race: the others' cars are driven here as their states say. */
  add(racer) {
    this.byId.set(racer.netId, racer);
    if (this.owns(racer)) return;
    racer.remote = true;
    racer.netCar = new RemoteCar();
    racer.netCar.ground = (x, y, z) => {
      const hit = this.race.world.raycast(x, y, z + 3, 0, 0, -1, 40);
      return hit ? z + 3 - hit.t : null;
    };
    racer.netCar.onMoved = () => this.#pass(racer, true);
    racer.physics.setRemote(racer.netCar);
    this.#pass(racer, false);
  }

  /** Another browser's car passing through the others (their collision groups), or not; never
   * bumping into a third browser's car here (physics/world.js 'remote'). */
  #pass(racer, ghost) {
    const group = ghost ? 'ghost' : 'remote';
    if (racer.physics.body.group === group) return;
    racer.netGhost = ghost;
    this.race.world.setGroup(racer.physics.body, group);
  }

  /** Whether another browser's car is (about) in one of this browser's cars. */
  #crowded(racer) {
    const P = racer.physics.P;
    const a = Math.hypot(...racer.physics.halfExtents);
    return this.race.racers.some((r) => !r.remote && !r.gone && r.physics
      && Math.hypot(r.physics.P[0] - P[0], r.physics.P[1] - P[1], r.physics.P[2] - P[2]) < a + Math.hypot(...r.physics.halfExtents));
  }

  /** Tells the server this browser is ready to race (it waits for every browser, then 'go'). */
  ready() {
    this.net.loaded();
  }

  /** The countdown's time now (s; "Go!!" at 5), or null before the server's 'go'. */
  /** Before the go: the names of the players whose browsers are still loading the race (not this
   * browser's), and the seconds the race waits for them at most (null: not said). */
  loading() {
    const room = this.net.room;
    const names = (room?.players ?? []).filter((p) => p.loaded === false && p.connected !== false && p.id !== this.net.id).map((p) => p.name);
    const left = room?.loadEnds ? Math.ceil((room.loadEnds - this.net.serverNow()) / 1000) : null;
    return { names, left: left !== null && left > 0 ? left : null };
  }

  countdownTime() {
    return this.startAt === null ? null : (this.net.serverNow() - this.startAt) / 1000;
  }

  /** The seconds the cars still racing have left before they are out (DNF; 0 or less: out now),
   * or null while no player is home yet. */
  dnfLeft() {
    return this.dnfAt === null ? null : (this.dnfAt - this.net.serverNow()) / 1000;
  }

  /** Each frame, before the physics steps: the physics' clock, the other cars' corrections,
   * inputs and flags, and the events due. */
  beforeStep(dt) {
    const world = this.race.world;
    this.#hook();
    // the physics' current step was now less world.time + dt (the steps to come catch up), on the
    // server's clock; then a step at a time. (A frame too long for the physics loses time: the
    // cars stand still for it, the clock doesn't.)
    // (tests running the race faster than its clock update it more than once a frame: the clock
    // then goes on from where the steps took it)
    const at = this.race.frameAt;
    // A frame longer than the physics' 6 steps (a slow phone) moves the physics on less than the
    // time that passed: each step then stands for more of the clock (stepScale), so the clock keeps
    // to the server's, the followed and coasting cars move on in real time, and corrections fade
    // out in real time.
    const frame = !Number.isFinite(at) || at !== this.frameAt || this.stepTime === null;
    let real = 0;
    let lost = 0;
    if (frame) {
      real = Number.isFinite(at) && Number.isFinite(this.frameAt) ? Math.min(0.5, Math.max(0, at - this.frameAt)) : dt;
      const ran = dt * Math.max(1, this.race.timeScale ?? 1);
      this.stepScale = ran > 1e-4 && real > 0 ? Math.max(0.25, Math.min(8, real / ran)) : 1;
      if (Math.abs(this.stepScale - 1) < 0.02) this.stepScale = 1;
      else lost = Math.max(0, real - ran);
      this.frameAt = at;
      const now = Number.isFinite(at) ? performance.timeOrigin + at * 1000 + (this.net.offset ?? 0) : this.net.serverNow();
      this.stepTime = now - (world.time + dt) * 1000 * this.stepScale;
    }
    // the cars driven here on their physics: the nearest, as many as the budget allows (none when
    // tests run the race faster than its clock); a crash or a spin is followed
    const sims = this.race.timeScale === 1 ? this.#simulated() : null;
    const started = this.race.phase === 'racing' || this.race.phase === 'finished';   // after "Go!!"
    for (const racer of this.byId.values()) {
      if (!racer.remote || racer.gone) continue;
      const car = racer.netCar;
      const physics = racer.physics;
      const flags = car.flags;
      const want = !sims || !started || (flags & (CRASHED | SPIN)) ? 'follow' : sims.has(racer) ? 'sim' : 'coast';
      if (want !== car.mode && car.latest) this.#mode(racer, want);
      if (car.mode === 'sim') {
        if (lost > 0.002) physics.advance(lost);      // a frame too long for the physics: on by what it lost
        this.#correct(racer);
        this.#steer(car);
      } else if (car.mode === 'coast') this.#coast(racer);
      else this.#follow(car, dt, frame);
      car.scale = this.stepScale;
      physics.fadeOffset(real, this.#fadeTime(car, physics));
      racer.hidden = (flags & HIDDEN) !== 0;
      physics.boost.count = flags & BOOST ? 1 : 0;
      physics.autoBrake = (flags & BRAKE) !== 0;
      const crashed = (flags & CRASHED) !== 0;
      if (crashed && !physics.crashed) this.race.crashDriver?.(racer);      // its driver thrown out
      if (!crashed && physics.crashed) this.race.ragdolls?.end(racer);      // put back: in the seat
      physics.crashed = crashed;
      // a ghost as its browser says; put somewhere else (back on the track, swapped), passing
      // through this browser's cars until clear of them: it lands on them otherwise
      if (car.movedAt !== null && this.stepTime - car.movedAt > PASS && !this.#crowded(racer)) car.movedAt = null;
      this.#pass(racer, (flags & GHOST) !== 0 || car.movedAt !== null);
    }
    this.#due(this.stepTime);
    this.physicsFrom = performance.now();
  }

  /** After each physics step: the clock on a step; the poses of the copies driven here kept, and
   * where this browser's cars were (to believe a hit on them or not). */
  #hook() {
    if (this.stepHook) return;
    const v = [0, 0, 0];
    const w = [0, 0, 0];
    this.stepHook = (h) => {
      if (this.stepTime === null) return;
      this.stepTime += h * 1000 * this.stepScale;
      for (const racer of this.byId.values()) {
        if (racer.gone) continue;
        const car = racer.physics;
        if (racer.remote) {
          if (racer.netCar.mode !== 'sim') continue;
          car.velocities(v, w);
          racer.netCar.history.push(this.stepTime, car.current.p, car.current.q, v, w);
        } else {
          let trail = this.trails.get(racer);
          if (!trail) this.trails.set(racer, (trail = new History(Math.ceil(HISTORY * 90) + 8)));
          trail.push(this.stepTime, car.current.p, car.current.q, car.V, car.W);
        }
      }
    };
    this.race.world.stepHooks.add(this.stepHook);
  }

  /** A copy driven here (mode 'sim') corrected with its newest state: compared with where the copy
   * was at that state's time, the difference (and the velocity's, for the time since) moves it now;
   * the poses kept since move with it, so the next state is compared with the corrected path. */
  #correct(racer) {
    const car = racer.netCar;
    const S = car.pending;
    if (!S || S.t <= car.applied) return;
    car.pending = null;
    car.applied = S.t;
    const physics = racer.physics;
    const now = this.stepTime;
    const k = S.k ?? 0;
    // put somewhere else (its count of moves went up): there at once, passing through cars a while
    if (car.lastK !== null && k !== car.lastK) {
      car.lastK = k;
      this.#snap(racer, S, now, false);
      car.movedAt = now;
      car.onMoved?.();
      return;
    }
    car.lastK = k;
    const H = car.history.sample(S.t, TMP_H);
    let dp; let dq; let dv; let dw; let e;
    if (H) {
      // the state against the copy then, the velocity's difference carried on to now
      e = (now - S.t) / 1000;            // (below 0: a state from just ahead of this browser's physics)
      dv = sub(S.v, H.v);
      dw = sub(S.w, H.w);
      const q = alignQ(S.q, H.q);
      const dq0 = normalize(mul(q, conj(H.q, TMP_C), [0, 0, 0, 1]));
      const dp0 = sub(S.p, H.p);
      dp = [dp0[0] + dv[0] * e, dp0[1] + dv[1] * e, dp0[2] + dv[2] * e];
      dq = normalize(mul(rotation(dw, e, [0, 0, 0, 1]), dq0, [0, 0, 0, 1]));
      this.stats0.horizon += now - S.t;
      this.stats0.horizons++;
      if (Math.hypot(...dp) > SNAP) {
        this.#snap(racer, S, now, false);
        return;
      }
      physics.correct(dp, dq, dv, dw);
      car.history.shift(Math.min(S.t, car.history.newest ?? S.t), S.t, dp0, dq0, dv, dw);
      this.trace?.push([racer.netId, Math.round(now), Math.round(now - S.t), +Math.hypot(...dp0).toFixed(3), +Math.hypot(...dp).toFixed(3),
        +Math.hypot(...dv).toFixed(3), +(2 * Math.acos(Math.min(1, Math.abs(dq0[3]))) * 57.3).toFixed(2)]);
    } else {
      // no pose kept for then (a long stall, or just started): the state carried on to now
      // against the copy now
      const T = carry(S, Math.min(HORIZON, Math.max(0, now - S.t)));
      physics.velocities(TMP_V, TMP_W);
      dp = sub(T.p, physics.current.p);
      if (Math.hypot(...dp) > SNAP) {
        this.#snap(racer, S, now, false);
        return;
      }
      dq = normalize(mul(alignQ(T.q, physics.current.q), conj(physics.current.q, TMP_C), [0, 0, 0, 1]));
      dv = sub(T.v, TMP_V);
      dw = sub(T.w, TMP_W);
      physics.correct(dp, dq, dv, dw);
      car.history.clear();
    }
    this.stats0.corrections++;
    this.stats0.correction += Math.hypot(...dp);
  }

  /** A copy's steering now: its newest state's, carried on the way it was moving for the time since
   * (as far as STEER_AHEAD at most, easing off: a steering that eases towards a target, as the
   * game's input and AI do, keeps going a little), so a turn coming in starts here sooner. */
  #steer(car) {
    const S = car.latest;
    if (!S || !this.trend) return;
    const e = Math.max(0, this.stepTime - S.t) / 1000;
    const ahead = STEER_AHEAD * (1 - Math.exp(-e / STEER_AHEAD));
    car.input.steering = Math.max(-1, Math.min(1, S.steering + (car.steerRate ?? 0) * ahead));
  }

  /** A followed car's playback clock: followDelay behind now, moving on in real time a little
   * faster or slower (CATCH_UP) to keep that distance, so a stall or a change of the link is taken
   * up smoothly; far off (the start, a long stall), there at once. */
  #follow(car, dt, frame) {
    const target = this.stepTime - car.followDelay(dt);
    if (car.time === null || Math.abs(target - car.time) > 1500) {
      car.time = target;
      car.rate = 1;
    } else if (frame) car.rate = 1 + Math.max(-CATCH_UP, Math.min(CATCH_UP, (target - car.time) / 1000));
  }

  /** How long a copy's drawn offset takes to fade (s): OFFSET_TIME, more on a jittery link, and
   * more for a big offset (OFFSET_PER_M a metre: a few metres after a stall slide back at a steady
   * pace instead of whipping across), at most OFFSET_TIME_MAX. */
  #fadeTime(car, physics) {
    const o = physics.offset;
    const size = o.on ? Math.hypot(o.p[0], o.p[1], o.p[2]) : 0;
    return Math.min(OFFSET_TIME_MAX, OFFSET_TIME + car.jitter / 1000 + size * OFFSET_PER_M);
  }

  /** A coasting copy (kinematic, carried on from its newest state): a new state moves it to where
   * that one carries on to now, the drawn car fading over (put somewhere else: there at once). */
  #coast(racer) {
    const car = racer.netCar;
    const S = car.pending;
    if (S && S.t > car.applied) {
      car.pending = null;
      car.applied = S.t;
      const k = S.k ?? 0;
      const moved = car.lastK !== null && k !== car.lastK;
      car.lastK = k;
      const pose = car.coast(this.stepTime);
      racer.physics.moveTo(pose.p, pose.q, pose.v, pose.w, !moved);
      if (moved) {
        car.movedAt = this.stepTime;
        car.onMoved?.();
        this.stats0.snaps++;
      }
      car.last = [...pose.p];
      car.lastK = k;
    }
    car.time = this.stepTime;
  }

  /** The copies that run on their physics this frame: the nearest to this browser's car, at most
   * maxSim of them, maxSim following the physics' time here (the budget: fewer on a slow phone,
   * all on a computer); one without a state for a while always (STALE). */
  #simulated() {
    const now = performance.now();
    if (now - this.budgetAt > 500) {
      this.budgetAt = now;
      if (this.physicsMs > PHYSICS_BUDGET && this.maxSim > 1) this.maxSim--;
      else if (this.physicsMs < PHYSICS_BUDGET * 0.5 && this.maxSim < MAX_SIM && now - (this.raisedAt ?? 0) > 2000) {
        this.maxSim++;
        this.raisedAt = now;
      }
    }
    const me = this.race.player?.physics?.P;
    const near = [];
    const sims = new Set();
    for (const racer of this.byId.values()) {
      if (!racer.remote || racer.gone || !me) continue;
      // no state for a while (a stalled link): on its physics, it keeps to the ground and the walls
      // as it drives on, longer than coasting may carry it
      const latest = racer.netCar.latest;
      if (latest && this.stepTime - latest.t > STALE) {
        sims.add(racer);
        continue;
      }
      const P = racer.physics.P;
      const d = Math.hypot(P[0] - me[0], P[1] - me[1], P[2] - me[2]);
      if (d < (racer.netCar.mode === 'sim' ? this.simNear * 1.25 : this.simNear)) near.push([d, racer]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, racer] of near.slice(0, this.maxSim)) sims.add(racer);
    return sims;
  }

  /** A copy put where its state says (carried on to now). keepLook: the drawn car fades over. */
  #snap(racer, S, now, keepLook) {
    const T = carry(S, Math.min(HORIZON, Math.max(0, now - S.t)));
    racer.physics.moveTo(T.p, T.q, T.v, T.w, keepLook);
    racer.netCar.history.clear();
    this.stats0.snaps++;
  }

  /** A remote car from following its states to being driven here, or back. */
  #mode(racer, mode) {
    const car = racer.netCar;
    const physics = racer.physics;
    car.mode = mode;
    physics.remoteMode(mode);
    car.history.clear();
    car.last = null;
    car.lastK = null;
    if (mode === 'follow' || mode === 'coast') {
      // drawn from where it is, fading over to its states (coasting: carried on to now)
      if (mode === 'follow') car.delay = car.followTarget();
      car.time = this.stepTime - (mode === 'coast' ? 0 : car.delay);
      car.rate = 1;
      if (!car.states.length) return;
      const pose = mode === 'coast' ? car.coast(car.time) : car.sample(car.time);
      physics.moveTo(pose.p, pose.q, pose.v, pose.w, true);
      car.applied = car.latest.t;
      car.pending = null;
      car.lastK = car.latest.k ?? 0;
      return;
    }
    // driven here again: from its newest state, carried on to now
    const S = car.latest;
    if (!S) return;
    const T = carry(S, Math.min(HORIZON, Math.max(0, this.stepTime - S.t)));
    // (put back after a crash: there at once, passing through cars a while; else faded over)
    const far = Math.hypot(T.p[0] - physics.current.p[0], T.p[1] - physics.current.p[1], T.p[2] - physics.current.p[2]) > FADE_FAR;
    physics.moveTo(T.p, T.q, T.v, T.w, !far);
    if (far) {
      car.movedAt = this.stepTime;
      car.onMoved?.();
    }
    car.applied = S.t;
    car.pending = null;
    car.lastK = S.k ?? 0;
  }

  /** Each frame, after the physics: the states of the cars this browser drives, 30 times a second
   * (twice a second their distances to the server too). */
  afterStep(dt) {
    if (this.physicsFrom !== undefined) this.physicsMs += (performance.now() - this.physicsFrom - this.physicsMs) * 0.1;
    this.sendTime += dt;
    this.distanceTime += dt;
    if (this.sendTime < SEND_EVERY || this.stepTime === null) return;
    this.sendTime = Math.min(this.sendTime - SEND_EVERY, SEND_EVERY);
    const t = this.stepTime;
    const cars = [];
    for (const racer of this.byId.values()) {
      if (racer.remote || racer.gone) continue;
      const car = racer.physics;
      const e = racer.effects;
      const f = (car.crashed ? CRASHED : 0) | (racer.hidden ? HIDDEN : 0)
        | ((e?.ghostTime ?? 0) > 0 || (e?.ghostRef ?? 0) > 0 ? GHOST : 0) | (car.boost.count > 0 ? BOOST : 0)
        | (car.slide ? SLIDE | (car.slide.direction < 0 ? SLIDE_LEFT : 0) : 0) | (car.yawLock ? SPIN : 0) | (car.autoBrake ? BRAKE : 0);
      // the tyres sliding on the ground (a bit a wheel): their tracks and dust (wheel-effects.js)
      const slip = car.wheels.reduce((m, w, i) => m | (w.contact && (w.sliding || w.spinning || w.locked) ? 1 << i : 0), 0);
      const v = [0, 0, 0];
      const w = [0, 0, 0];
      car.velocities(v, w);
      cars.push({
        id: racer.netId, slot: this.slotOf.get(racer.netId) ?? 0, flags: f, k: racer.warps ?? 0, slip, gear: car.gear,
        p: car.current.p, q: car.current.q, v, w,
        steering: car.steering, throttle: car.throttleInput, rpm: car.rpm, s: racer.state.s,
      });
    }
    if (!cars.length) return;
    if (typeof this.net.sendFast === 'function') {
      const packet = wire.encode(this.seq++, t, cars);
      if (this.net.sendFast(packet)) this.stats0.sent++;
      if (this.distanceTime >= DISTANCE_EVERY) {
        this.distanceTime = 0;
        this.net.sendState(Math.round(t), cars.map((c) => ({ id: c.id, s: Math.round(c.s * 10) / 10 })));
      }
    } else {
      this.net.sendState(Math.round(t), cars.map((c) => ({
        id: c.id, t: Math.round(t), p: round(c.p, 1000), q: round(c.q, 100000), v: round(c.v, 100), w: round(c.w, 100),
        st: Math.round(c.steering * 1000) / 1000, th: Math.round(c.throttle * 100) / 100, rpm: Math.round(c.rpm), g: c.gear,
        s: Math.round(c.s * 10) / 10, f: c.flags, ws: c.slip, ...(c.k ? { k: c.k } : {}),
      })));
    }
  }

  /** A car this browser drives crossed the line. */
  finished(racer, time) {
    this.net.sendEvent({ e: 'finish', car: racer.netId, time });
  }

  // ---- what this browser's cars do with the power-ups, to the others --------------------------------

  /** An effect one of them got: the others apply it too, with what it went for (effects/car-effects.js). */
  effect(racer, name, attacker, choices) {
    const m = { e: 'fx', car: racer.netId, at: this.#now(), name };
    if (attacker?.netId) m.by = attacker.netId;
    if (choices.targets.length) m.targets = choices.targets;
    if (choices.rand.length) m.rand = choices.rand;
    this.net.sendEvent(m);
  }

  /** One of its effects ended (extra: what that effect says about how). */
  ended(racer, type, extra) {
    this.net.sendEvent({ e: 'end', car: racer.netId, at: this.#now(), type, ...extra });
  }

  /** It was put back on the track: its effects ended. */
  reset(racer) {
    this.net.sendEvent({ e: 'reset', car: racer.netId, at: this.#now() });
  }

  /** It took a crate (got: a power-up from it). */
  crate(crate, racer, got) {
    const i = this.race.crates.crates.indexOf(crate);
    if (i >= 0) this.net.sendEvent({ e: 'crate', car: racer.netId, at: this.#now(), i, got });
  }

  /** A missile hit it (the missile blows up at it in the other browsers too). */
  boom(projectile, racer) {
    if (projectile.netId) {
      this.claimed.add(`${projectile.netId}>${racer.netId}`);
      this.net.sendEvent({ e: 'boom', car: racer.netId, at: this.#now(), id: projectile.netId });
    }
  }

  /** One of them swapped places with another browser's car (the Alien's swap): that browser puts
   * its car at `pose` ({ p (the model's origin), q, v, w, centre (of mass) }) with `state` ({ s,
   * side, off }); here it is drawn there from now on. */
  swap(other, pose, state) {
    this.net.sendEvent({ e: 'swap', car: other.netId, at: this.#now(), p: round(pose.p, 1000), q: round(pose.q, 100000),
      v: round(pose.v, 100), w: round(pose.w, 100), ...state });
    const t = this.stepTime ?? this.net.serverNow();
    other.netCar.warp({ p: pose.centre, q: pose.q, v: pose.v, w: pose.w }, t);
    other.physics.moveTo(pose.centre, pose.q, pose.v, pose.w, false);
  }

  /** A shot fired (projectiles.js, every browser's copy of every shot): the others' shots are kept
   * a while, to believe what they say they hit. */
  fired(projectile) {
    if (!projectile.netId || !projectile.shooter?.remote) return;
    this.shots.set(projectile.netId, { effect: projectile.data?.CarEffect ?? null, time: this.race.clock });
    if (this.shots.size > 64) for (const [id, s] of this.shots) if (this.race.clock - s.time > 20) this.shots.delete(id);
  }

  /** Fair hits: one of this browser's cars (shooter) hit another browser's car (victim) on this
   * screen, with `effect`: shot (a projectile) or a smash (touch). That browser applies it, if it
   * believes it. */
  claim(victim, shooter, effect, shot = null) {
    if (!victim?.remote || victim.gone || !shooter || !this.owns(shooter) || !effect) return;
    if (shot) {
      const key = `${shot.netId}>${victim.netId}`;      // (a death bat or an earth strike hits several)
      if (!shot.netId || this.claimed.has(key)) return;
      this.claimed.add(key);
    } else {
      const key = `${shooter.netId}>${victim.netId}`;
      if (this.race.clock - (this.touchClaims.get(key) ?? -Infinity) < TOUCH_EVERY) return;
      this.touchClaims.set(key, this.race.clock);
    }
    this.stats0.claims++;
    this.net.sendEvent({ e: 'hit', car: victim.netId, by: shooter.netId, at: this.#now(), name: effect,
      ...(shot ? { shot: shot.netId } : { touch: true }), p: round(victim.physics.P, 100) });
  }

  #now() {
    return Math.round(this.stepTime ?? this.net.serverNow());
  }

  /** What the results screen shows: every car by its player's name (the AI racers by their
   * drivers'), in the server's order, and the winner's name. */
  outcome() {
    const rows = (this.results ?? []).map((r) => {
      const racer = this.byId.get(r.id);
      return {
        name: r.name, ai: r.ai, driver: racer?.driver, car: racer?.car,
        time: r.time, dnf: r.time === null, player: r.id === this.net.id,
      };
    });
    return { online: true, rows, winner: rows[0]?.name ?? '', place: rows.findIndex((r) => r.player) + 1 };
  }

  /** What the network panel shows (net-panel.js): the link, how the states come, the corrections. */
  stats() {
    // the rates over the last two seconds or so (a snapshot of the counters every 2 s)
    const now = performance.now();
    const counters = () => ({ since: now, packets: this.stats0.packets, bytes: this.stats0.bytes, sent: this.stats0.sent,
      corrections: this.stats0.corrections, correction: this.stats0.correction });
    if (!this.window || now - this.window.since > 2000) {
      this.windowBefore = this.window ?? { since: this.stats0.since, packets: 0, bytes: 0, sent: 0, corrections: 0, correction: 0 };
      this.window = counters();
    }
    const w = this.windowBefore;
    const c = counters();
    const s = { ...this.stats0, packets: c.packets - w.packets, bytes: c.bytes - w.bytes, sent: c.sent - w.sent,
      corrections: c.corrections - w.corrections, correction: c.correction - w.correction, since: w.since };
    const seconds = Math.max(1e-3, (now - s.since) / 1000);
    const remote = [...this.byId.values()].filter((r) => r.remote && !r.gone);
    const mean = (f) => (remote.length ? remote.reduce((sum, r) => sum + f(r), 0) / remote.length : 0);
    let lost = 0; let late = 0; let packets = 0;
    for (const x of this.senders.values()) { lost += x.lost; late += x.late; packets += x.packets; }
    const out = {
      transport: this.net.fastKind ?? 'json', ping: Math.round(this.net.latency ?? 0),
      jitter: Math.round(Math.max(0, ...remote.map((r) => r.netCar.jitter))),
      age: Math.round(mean((r) => r.netCar.age ?? 0)),
      prediction: s.horizons ? Math.round(s.horizon / s.horizons) : 0,
      packetsIn: +(s.packets / seconds).toFixed(1), packetsOut: +(s.sent / seconds).toFixed(1), kbIn: +(s.bytes / 1024 / seconds).toFixed(1),
      lost, late, lostShare: packets ? +((100 * lost) / (packets + lost)).toFixed(1) : 0,
      corrections: +(s.corrections / seconds).toFixed(1), correction: s.corrections ? +(s.correction / s.corrections).toFixed(3) : 0,
      snaps: s.snaps, offset: +mean((r) => (r.physics.offset.on ? Math.hypot(...r.physics.offset.p) : 0)).toFixed(3),
      following: remote.filter((r) => r.netCar.mode === 'follow').length, coasting: remote.filter((r) => r.netCar.mode === 'coast').length,
      simulated: remote.filter((r) => r.netCar.mode === 'sim').length, maxSim: this.maxSim, physicsMs: +this.physicsMs.toFixed(2), delay: Math.round(mean((r) => (r.netCar.mode === 'follow' ? r.netCar.delay : 0))),
      cars: remote.length, hits: s.hits, refused: s.refused, dupes: s.dupes, claims: s.claims,
    };
    return out;
  }

  /** The panel's counters from zero again. */
  resetStats() {
    Object.assign(this.stats0, { packets: 0, bytes: 0, sent: 0, corrections: 0, correction: 0, snaps: 0, horizon: 0, horizons: 0,
      hits: 0, refused: 0, dupes: 0, claims: 0, since: performance.now() });
    this.window = null;
    for (const x of this.senders.values()) Object.assign(x, { lost: 0, late: 0, packets: 0 });
  }

  /** A fast packet: another browser's cars (only the ones it drives count). */
  #fast({ from, data }) {
    const packet = wire.decode(data);
    if (!packet) return;
    const arrival = this.net.serverNow();
    const t = wire.fullTime(packet.time32, arrival);
    const sender = this.senders.get(from) ?? { seq: null, lost: 0, late: 0, packets: 0 };
    this.senders.set(from, sender);
    sender.packets++;
    if (sender.seq !== null) {
      const gap = (packet.seq - sender.seq) & 0xffff;
      if (gap === 0 || gap > 0x8000) sender.late++;           // repeated, or overtaken by a newer one
      else sender.lost += gap - 1;
    }
    if (sender.seq === null || ((packet.seq - sender.seq) & 0xffff) < 0x8000) sender.seq = packet.seq;
    this.stats0.packets++;
    this.stats0.bytes += data.byteLength;
    for (const c of packet.cars) {
      const racer = this.byId.get(this.bySlot.get(c.slot));
      if (!racer?.remote || racer.gone || racer.owner !== from) continue;      // only its own cars
      racer.netCar.push({ ...c, t }, arrival);
    }
  }

  /** A JSON state: the distances for the server (nothing here), or the cars of a browser without
   * the fast lane (as it sent them before it). */
  #state(m) {
    const arrival = this.net.serverNow();
    for (const c of m.cars ?? []) {
      const racer = this.byId.get(c.id);
      if (!racer?.remote || !c.p || !c.q || racer.owner !== m.from) continue;
      racer.netCar.push({
        t: c.t ?? m.time, p: c.p, q: c.q, v: c.v ?? [0, 0, 0], w: c.w ?? [0, 0, 0], k: (c.k ?? 0) & 255, flags: c.f ?? 0,
        steering: c.st ?? 0, throttle: c.th ?? 0, rpm: c.rpm, gear: c.g ?? 0, slip: c.ws, s: c.s,
      }, arrival);
    }
  }

  #event(m) {
    if (m.e === 'finish') {
      const racer = this.byId.get(m.car);
      if (racer?.remote && racer.state.finished === null) {
        racer.state.finished = m.time;
        if (!racer.isAi) {
          const place = 1 + this.race.racers.filter((r) => r !== racer && r.state.finished !== null && r.state.finished <= m.time).length;
          this.race.hud?.feed?.(racer, 'finish', place);
        }
      }
      return;
    }
    if (m.e === 'hit') {
      this.#hit(m);
      return;
    }
    if (typeof m.at === 'number') this.queue.push(m);        // at: when it happened (server ms)
    else this.#apply(m);
  }

  /** The events the race's time has got to (target: its time), each browser's in the order sent. */
  #due(target) {
    if (!this.queue.length) return;
    const waiting = [];
    const held = new Set();
    for (const m of this.queue) {
      if (held.has(m.from) || m.at > target) {
        held.add(m.from);
        waiting.push(m);
      } else this.#apply(m);
    }
    this.queue = waiting;
  }

  /** Another browser's event about one of its cars (or, a swap, about one of this browser's). */
  #apply(m) {
    const racer = this.racer(m.car);
    const race = this.race;
    if (!racer) return;
    switch (m.e) {
      case 'fx':
        if (racer.remote) racer.effects.apply(m.name, this.racer(m.by), m);
        break;
      case 'end':
        if (racer.remote) racer.effects.end(m.type, m);
        break;
      case 'reset':
        if (racer.remote) {
          racer.effects.reset();
          race.ragdolls?.end(racer);
        }
        break;
      case 'crate': {
        const crate = race.crates?.take(m.i);
        if (crate && m.got && crate.collectPfx) race.pfx?.start(crate.collectPfx, { follow: attachment(racer, {}) });
        break;
      }
      case 'boom':
        race.projectiles?.byNetId(m.id)?.netHit?.(racer);
        break;
      case 'swap':
        if (!racer.remote) this.#swapped(racer, m);
        break;
    }
  }

  /** Fair hits: another browser says its shot (or its smashing car) hit one of this browser's cars
   * on its screen. Applied if it is believable: this browser drives the car, it is recent, the car
   * was about where that browser saw it then and hasn't been put back since, the shot is one of
   * that browser's with that effect and hasn't hit the car here already. */
  #hit(m) {
    const racer = this.racer(m.car);
    const shooter = this.racer(m.by);
    if (!racer || racer.remote || !shooter || shooter.owner !== m.from || typeof m.name !== 'string') return;
    const refuse = () => { this.stats0.refused++; };
    if (!this.#claimable().has(m.name)) return refuse();
    const now = this.stepTime ?? this.net.serverNow();
    if (!(typeof m.at === 'number' && now - m.at <= HIT_LAG && m.at <= now + 100)) return refuse();
    if (racer.state.finished !== null || racer.effects.untouchable) return refuse();
    if ((racer.warpedAt ?? -Infinity) > m.at - 50) return refuse();         // put back (or swapped) since
    if (m.shot !== undefined) {
      if (typeof m.shot !== 'string') return refuse();
      if (this.claimed.has(`${m.shot}>${racer.netId}`)) {        // it hit here already (this screen saw it too)
        this.stats0.dupes++;
        return;
      }
      const shot = this.shots.get(m.shot);
      if (shot && shot.effect !== m.name) return refuse();
      if (!shot && !m.shot.startsWith(`${shooter.netId}:`)) return refuse();
    } else if (!(shooter.effects.counts.smash > 0 || shooter.effects.smashEffect === m.name)) return refuse();
    // where the car was then, against where the shooter saw it
    const trail = this.trails.get(racer);
    const then = trail?.sample(m.at, TMP_H);
    if (then && Array.isArray(m.p) && m.p.length === 3) {
      const reach = HIT_REACH + Math.hypot(...then.v) * HIT_REACH_TIME;
      if (Math.hypot(then.p[0] - m.p[0], then.p[1] - m.p[1], then.p[2] - m.p[2]) > reach) return refuse();
    }
    if (m.shot !== undefined) this.claimed.add(`${m.shot}>${racer.netId}`);
    if (racer.effects.hit(m.name, shooter)) {
      this.stats0.hits++;
      const projectile = m.shot !== undefined ? this.race.projectiles?.byNetId(m.shot) : null;
      if (projectile) {
        projectile.netHit?.(racer);
        this.boom(projectile, racer);
      }
    }
  }

  /** The effects a hit may bring: what the shots and the smashing cars give (CarEffectDB's CarEffect
   * and SmashCarEffect values), once. */
  #claimable() {
    if (this.claimableSet) return this.claimableSet;
    const set = new Set();
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if ((k === 'CarEffect' || k === 'SmashCarEffect') && typeof v === 'string' && v) set.add(v);
        else walk(v);
      }
    };
    walk(this.race.rules?.effects);
    this.claimableSet = set;
    return set;
  }

  /** Another browser's car swapped places with this browser's `racer` (the Alien's swap): it goes
   * where that car was, moving as it moved. */
  #swapped(racer, m) {
    racer.physics.setPose(m.p, m.q, m.v, m.w);
    Object.assign(racer.state, { s: m.s, side: m.side, off: m.off });
    racer.warps = (racer.warps ?? 0) + 1;
    this.moved(racer);
    if (racer === this.race.player) this.race.chase?.reset();
  }

  /** One of this browser's cars was put somewhere else (put back, swapped): hits from before don't
   * count any more. */
  moved(racer) {
    racer.warpedAt = this.stepTime ?? this.net.serverNow();
    this.trails.get(racer)?.clear();
  }

  /** A player left: their car leaves the race (its body out of the world, not drawn). */
  #left(id) {
    const racer = this.byId.get(id);
    if (!racer || racer.gone) return;
    racer.gone = true;
    racer.root.visible = false;
    racer.hidden = true;
    if (!racer.isAi) this.race.hud?.feed?.(racer, 'left');
    racer.effects?.reset();
    this.race.ragdolls?.end(racer);
    this.race.hud?.remove?.(racer);
    this.race.world.removeCar(racer.physics);
  }

  /** The host left and `id` is the new one: if it is this browser, it drives the AI racers now,
   * on from where they are. */
  #host(id) {
    this.host = id;
    for (const racer of this.byId.values()) {
      if (!racer.isAi || racer.gone || racer.owner === id) continue;
      racer.owner = id;
      if (id !== this.net.id) continue;
      racer.remote = false;
      racer.netCar = null;
      racer.physics.setRemote(null);
      racer.physics.autoBrake = false;
      racer.physics.clearOffset();
      racer.netGhost = false;
      this.race.world.setGroup(racer.physics.body, 'car');
      this.race.driveAi?.(racer);
    }
  }

  dispose() {
    for (const [type, fn] of Object.entries(this.listeners)) this.net.off(type, fn);
    if (this.stepHook) this.race.world?.stepHooks.delete(this.stepHook);
  }
}

/** A state carried on t ms from its time: along its velocity, turning with it (the path bends as
 * the car turns, as a car's does), falling as it falls. */
function carry(S, t) {
  const e = t / 1000;
  const out = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [...S.v], w: [...S.w] };
  // the velocity turned by the yaw rate over the time: an arc on the ground
  const yaw = S.w[2] * e;
  if (Math.abs(yaw) > 1e-4) {
    const s = Math.sin(yaw) / S.w[2]; const c = (1 - Math.cos(yaw)) / S.w[2];
    out.p[0] = S.p[0] + S.v[0] * s - S.v[1] * c;
    out.p[1] = S.p[1] + S.v[1] * s + S.v[0] * c;
    const cy = Math.cos(yaw); const sy = Math.sin(yaw);
    out.v[0] = S.v[0] * cy - S.v[1] * sy;
    out.v[1] = S.v[0] * sy + S.v[1] * cy;
  } else {
    out.p[0] = S.p[0] + S.v[0] * e;
    out.p[1] = S.p[1] + S.v[1] * e;
  }
  out.p[2] = S.p[2] + S.v[2] * e;
  turn(S.q, S.w, e, out.q);
  return out;
}

/** A coasting car's state S carried on `ms` (dead reckoning kept to the track): along its velocity
 * turned by its yaw rate, the rate easing off (YAW_EASE: a car stops turning in a moment, it
 * doesn't spin on); its height carried on with its vertical speed and how that was changing (S.az:
 * over a crest, through a dip, flying), and kept to the ground where the car was on the ground and
 * the ground there agrees (never under it; kept to it unless carried TRUST and more above it: the
 * probe sees only the track's mesh, not a dock or a ramp of the level's other bodies), its pitch and
 * roll then as they were, turned only about up.
 * ground: (x, y, z) => the ground's height under a point, or null. */
function glide(S, ms, ground) {
  const e = ms / 1000;
  const out = { p: [S.p[0], S.p[1], S.p[2]], q: [0, 0, 0, 1], v: [...S.v], w: [...S.w] };
  // the arc: a few steps of the velocity turned by the easing yaw (a turn of w z tau (1 - e^(-t/tau)))
  const steps = Math.max(1, Math.min(8, Math.ceil(e / 0.05)));
  const h = e / steps;
  const yawAt = (t) => S.w[2] * YAW_EASE * (1 - Math.exp(-t / YAW_EASE));
  for (let i = 0; i < steps; i++) {
    const a = yawAt((i + 0.5) * h);
    const c = Math.cos(a); const s = Math.sin(a);
    out.p[0] += (S.v[0] * c - S.v[1] * s) * h;
    out.p[1] += (S.v[0] * s + S.v[1] * c) * h;
  }
  const yaw = yawAt(e);
  const cy = Math.cos(yaw); const sy = Math.sin(yaw);
  out.v[0] = S.v[0] * cy - S.v[1] * sy;
  out.v[1] = S.v[0] * sy + S.v[1] * cy;
  out.w[2] = S.w[2] * Math.exp(-e / YAW_EASE);
  // the height: its vertical speed, and how that was changing
  const az = S.az ?? 0;
  const z = S.p[2] + S.v[2] * e + 0.5 * az * e * e;
  out.v[2] = S.v[2] + az * e;
  // on the ground then (its height off it, once a state)? kept to it, where the ground agrees
  if (S.h0 === undefined) {
    const g = ground?.(S.p[0], S.p[1], S.p[2]) ?? null;
    S.h0 = g === null ? null : S.p[2] - g;
  }
  const onGround = S.h0 !== null && S.h0 < GROUNDED;
  const below = onGround ? ground?.(out.p[0], out.p[1], z) ?? null : null;
  // never under the ground; kept to it unless the height carried on is TRUST and more above it (a
  // dock or a ramp the probe doesn't see under the car: then the carried height, eased over)
  const gap = below === null ? Infinity : z - (below + S.h0);
  const trust = gap <= 0 ? 1 : Math.max(0, Math.min(1, (TRUST + 1 - gap)));
  out.p[2] = trust ? z - gap * trust : z;
  if (onGround) {
    out.w[0] = out.w[1] = 0;
    const half = yaw / 2;
    mul([0, 0, Math.sin(half), Math.cos(half)], S.q, out.q);   // turned about up only
    normalize(out.q);
  } else turn(S.q, S.w, Math.min(e, 0.25), out.q);
  return out;
}

function round(values, k) {
  return Array.from(values, (x) => Math.round(x * k) / k);
}

function copy(state, out) {
  for (let i = 0; i < 3; i++) {
    out.p[i] = state.p[i];
    out.v[i] = state.v[i];
    out.w[i] = state.w[i];
  }
  for (let i = 0; i < 4; i++) out.q[i] = state.q[i];
  out.k = state.k ?? 0;
  return out;
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Quaternions [x, y, z, w]: a b (b turned, then a); the inverse of a unit one; unit length. */
function mul(a, b, out) {
  const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1];
  const y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0];
  const z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3];
  const w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2];
  out[0] = x; out[1] = y; out[2] = z; out[3] = w;
  return out;
}

function conj(q, out) {
  out[0] = -q[0]; out[1] = -q[1]; out[2] = -q[2]; out[3] = q[3];
  return out;
}

function normalize(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  for (let i = 0; i < 4; i++) q[i] /= l;
  return q;
}

/** q, or -q (the same turn) if that is nearer to `to`. */
function alignQ(q, to) {
  const d = q[0] * to[0] + q[1] * to[1] + q[2] * to[2] + q[3] * to[3];
  return d < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q;
}

/** The turn by angular velocity w (world axes) over e seconds (e below 0: back). */
function rotation(w, e, out) {
  const a = Math.hypot(w[0], w[1], w[2]) * e;
  if (Math.abs(a) < 1e-9) {
    out[0] = out[1] = out[2] = 0; out[3] = 1;
    return out;
  }
  const s = Math.sin(a / 2) / (a / e);
  out[0] = w[0] * s; out[1] = w[1] * s; out[2] = w[2] * s; out[3] = Math.cos(a / 2);
  return out;
}

/** q turned on by angular velocity w (world axes) for e seconds. */
function turn(q, w, e, out) {
  const a = Math.hypot(w[0], w[1], w[2]) * e;
  if (a < 1e-6) {
    for (let i = 0; i < 4; i++) out[i] = q[i];
    return out;
  }
  const s = Math.sin(a / 2) / (a / e);
  const dx = w[0] * s; const dy = w[1] * s; const dz = w[2] * s; const dw = Math.cos(a / 2);
  // (dx, dy, dz, dw) * q
  out[0] = dw * q[0] + dx * q[3] + dy * q[2] - dz * q[1];
  out[1] = dw * q[1] - dx * q[2] + dy * q[3] + dz * q[0];
  out[2] = dw * q[2] + dx * q[1] - dy * q[0] + dz * q[3];
  out[3] = dw * q[3] - dx * q[0] - dy * q[1] - dz * q[2];
  return out;
}

function slerp(a, b, u, out) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let wa = 1 - u; let wb = u * sign;
  if (dot < 0.9995) {
    const theta = Math.acos(dot);
    const sin = Math.sin(theta);
    wa = Math.sin((1 - u) * theta) / sin;
    wb = (Math.sin(u * theta) / sin) * sign;
  }
  for (let i = 0; i < 4; i++) out[i] = wa * a[i] + wb * b[i];
  const n = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
  for (let i = 0; i < 4; i++) out[i] /= n;
  return out;
}

const TMP_H = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0] };
const TMP_C = [0, 0, 0, 1];
const TMP_V = [0, 0, 0];
const TMP_W = [0, 0, 0];
