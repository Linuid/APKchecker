// A car's sounds in a race, as the game plays them (the exe's code: see the spec, specs2/engine.md):
// - Its engine, every car's, the AI's too: the looping FMOD event CarDB names for it (Engine/V6,
//   Engine/V8_Muscle...), whose rpm and load the game sets every frame (EngineState, car-fx.js).
//   tools/web_car_audio.py recorded each engine at a grid of rpm and load values as seamless loops
//   (assets/car-audio.json). Here the loops around the sound's rpm and load play together, faded
//   into each other (equal power) and pitched to its rpm: a loop recorded at r rpm plays at rpm / r
//   (FMOD's pitch goes with rpm).
// - The player's car's knocks (the game has them for the local player's car only): a new touch
//   closing faster than 2.5 m/s plays Collision/Impact/<Generic or Metal> by the other thing's
//   surface (SurfaceTableDB ImpactSfx; another car is Metal), louder with the intensity
//   (closing speed - 2.5) / 32.5; while it keeps touching, Collision/Scrape/<surface> loops, higher
//   and louder with the sliding speed / 35 m/s, and stops the moment it lets go.
// - Water: Water/Splash as the player's car goes in (0.1 m^3 of its hull under: CarDB Chassis
//   Audio Bounce Threshold), louder the faster it drops in; Water/BigSplash for any car going in
//   faster than 15 m/s (Big Splash Threshold). A car with physics/fluids.js says when (its
//   frame()'s splash and bigSplash: call splash() and bigSplash()); without it they are worked out
//   here from the car's box.
// Every sound is placed as the power-ups' are (race-sounds.js): full volume up to the event's min
// distance, fading (linear squared) to nothing at its max distance, panned by where it is from the
// camera (the race's listener); times the player's effects volume. Nothing starts while the
// browser holds sound back.
import { soundLocked, volume } from '../sound.js';
import { EngineState } from './car-fx.js';

const { Howler } = window;
const PAN = 0.8;              // as race-sounds.js
const GLIDE = 0.015;          // seconds a voice's gain and pitch take to reach each frame's values
const IDLE_STOP = 0.3;        // seconds a silent engine loop keeps playing before it is stopped
const LET_GO = 0.02;          // seconds a scrape fades out when the touch ends (FMOD stops it outright)
const MIN_RATE = 0.25;
const MAX_RATE = 4;
const BIG_SPLASH_GAP = 0.5;   // web only: seconds before one car's big splash can play again

let dataPromise = null;
const clips = new Map();      // stem -> Promise<{ buffer, start, end } | null>

/** assets/car-audio.json, once. */
export function loadCarAudio() {
  dataPromise ??= fetch('assets/car-audio.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`car-audio.json: ${r.status}`))));
  return dataPromise;
}

function context() {
  return Howler?.ctx ?? null;
}

/** A recording, decoded (Opus, else MP3), with its loop's start and end: `seconds` long, past any
 * silence an MP3 encoder put in front. */
function clip(stem, seconds = 0) {
  if (!clips.has(stem)) {
    clips.set(stem, decode(stem, 'opus').catch(() => decode(stem, 'mp3')).then((buffer) => {
      let start = 0;
      if (seconds && buffer.duration > seconds + 0.005) {
        const data = buffer.getChannelData(0);
        const limit = Math.min(data.length, Math.round(0.06 * buffer.sampleRate));
        while (start < limit && Math.abs(data[start]) < 1e-4) start++;
        start /= buffer.sampleRate;
      }
      return { buffer, start, end: seconds ? Math.min(buffer.duration, start + seconds) : buffer.duration };
    }).catch((error) => {
      console.warn(`car audio ${stem}:`, error);
      return null;
    }));
  }
  return clips.get(stem);
}

async function decode(stem, ext) {
  const ctx = context();
  if (!ctx) throw new Error('no Web Audio');
  const response = await fetch(`assets/${stem}.${ext}`);
  if (!response.ok) throw new Error(`${ext}: ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}

/** The decoded clip now, or null while it loads. */
function ready(stem) {
  return clips.get(stem)?.done ?? null;
}

function track(stem, seconds) {
  const promise = clip(stem, seconds);
  if (!('done' in promise)) {
    promise.done = null;
    promise.then((c) => { promise.done = c; });
  }
  return promise;
}

/** A value's place among sorted grid values: [[index, weight]], equal-power weights. */
function around(values, x) {
  if (x <= values[0]) return [[0, 1]];
  const last = values.length - 1;
  if (x >= values[last]) return [[last, 1]];
  let i = 0;
  while (values[i + 1] < x) i++;
  const t = (x - values[i]) / (values[i + 1] - values[i]);
  return [[i, Math.cos(t * Math.PI / 2)], [i + 1, Math.sin(t * Math.PI / 2)]];
}

/** Straight between the points of a curve [[x, y...]]: the y at column `col`. */
function curveAt(curve, x, col = 1) {
  if (x <= curve[0][0]) return curve[0][col];
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const t = (x - curve[i - 1][0]) / (curve[i][0] - curve[i - 1][0]);
      return curve[i - 1][col] + (curve[i][col] - curve[i - 1][col]) * t;
    }
  }
  return curve[curve.length - 1][col];
}

/** Gain and pan of a 3D sound at `where` (game axes) from the listener { p, right } (race-sounds.js). */
function place(listener, where, near, far) {
  const d = [where[0] - listener.p[0], where[1] - listener.p[1], where[2] - listener.p[2]];
  const distance = Math.hypot(d[0], d[1], d[2]);
  let gain = 1;
  if (distance > near) {
    const t = far > near ? Math.min(1, (distance - near) / (far - near)) : 1;
    gain = (1 - t) * (1 - t);
  }
  let pan = 0;
  if (distance > 1e-3) {
    const r = listener.right;
    pan = Math.max(-1, Math.min(1, (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / distance));
  }
  return { gain, pan: pan * PAN };
}

/** A playing recording: source -> gain -> (the caller's output). */
class Voice {
  constructor(ctx, c, out, { loop = false, offset = 0, gain = 0, rate = 1 } = {}) {
    this.ctx = ctx;
    this.source = ctx.createBufferSource();
    this.source.buffer = c.buffer;
    this.source.loop = loop;
    if (loop) {
      this.source.loopStart = c.start;
      this.source.loopEnd = c.end;
    }
    this.source.playbackRate.value = rate;
    this.gainNode = ctx.createGain();
    this.gainNode.gain.value = gain;
    this.source.connect(this.gainNode).connect(out);
    this.source.start(ctx.currentTime, c.start + offset);
    this.ended = false;
    this.source.onended = () => { this.ended = true; this.gainNode.disconnect(); };
    this.silent = 0;
  }

  set(gain, rate) {
    const now = this.ctx.currentTime;
    this.gainNode.gain.setTargetAtTime(gain, now, GLIDE);
    if (rate !== undefined) this.source.playbackRate.setTargetAtTime(rate, now, GLIDE);
  }

  stop(fade = 0) {
    if (this.ended) return;
    const now = this.ctx.currentTime;
    if (fade > 0) this.gainNode.gain.setTargetAtTime(0, now, fade / 3);
    try { this.source.stop(now + fade); } catch { /* already stopped */ }
  }
}

/** Every car's sound goes through one volume on the way to the page's (the pause menu silences
 * them all at once). */
let bus = null;
function busOf(ctx) {
  if (bus?.context !== ctx) {
    bus = ctx.createGain();
    bus.connect(Howler.masterGain ?? ctx.destination);
  }
  return bus;
}

/** The cars' sounds silenced (the race paused) or back. */
export function muteCars(on) {
  if (bus) bus.gain.setTargetAtTime(on ? 0 : 1, bus.context.currentTime, 0.03);
}

/** Where a sound goes: gain -> stereo pan -> the cars' volume -> the page's (Howler's master). */
class Output {
  constructor(ctx) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner = ctx.createStereoPanner();
    this.gain.connect(this.panner).connect(busOf(ctx));
  }

  set(gain, pan) {
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(gain, now, GLIDE);
    this.panner.pan.setTargetAtTime(pan, now, GLIDE);
  }

  dispose() {
    this.gain.disconnect();
    this.panner.disconnect();
  }
}

export class CarAudio {
  /** Loads every recording the race's cars can play (their engines, the knocks and splashes), so
   * nothing is late; resolves when they have loaded (or failed to). */
  static preload(data, racers) {
    const stems = [];
    for (const racer of racers) {
      const engine = data.engines[data.cars[racer.car.id]?.engine];
      engine?.files.forEach((row, l) => row.forEach((stem, r) => stems.push([stem, engine.seconds[l][r]])));
    }
    for (const e of Object.values(data.impacts?.events ?? {})) e.files.forEach((stem) => stems.push([stem, 0]));
    for (const e of Object.values(data.scrapes?.events ?? {})) stems.push([e.file, e.seconds]);
    for (const e of [data.water?.splash, data.water?.bigSplash]) e?.files.forEach((stem) => stems.push([stem, 0]));
    return Promise.all(stems.map(([stem, seconds]) => track(stem, seconds)));
  }

  /** data: car-audio.json; options: { engine: the car's EngineState (car-fx.js; one of its own
   * otherwise, updated here), knocks: whether its touches and splashes sound (the player's car, as
   * in the game), submerged: (car) => m^3 of it under water, for a car without fluids.js (a rough
   * box estimate otherwise) }. */
  constructor(race, racer, data, options = {}) {
    this.race = race;
    this.racer = racer;
    this.car = racer.physics;
    this.data = data;
    this.rules = data.rules ?? {};
    this.ownEngine = !options.engine;
    this.engineState = options.engine ?? new EngineState(this.car);
    this.knocks = options.knocks ?? racer.player;
    this.submerged = options.submerged ?? null;
    this.engine = data.engines[data.cars[racer.car.id]?.engine] ?? null;
    this.ctx = context();
    this.voices = new Map();          // 'load,rpm' -> Voice
    this.shots = new Set();           // one-shots playing: { voice, out, where, info }
    this.scrapes = new Map();         // touch key ('<racer index or track>:<surface>') -> { voice, out, info }
    this.touches = new Map();         // this frame's touches: other (a car, or null) -> { closing, normal }
    this.touched = new Set();         // last frame's touch keys
    this.underwater = 0;              // m^3, last frame
    this.bigSplashWait = 0;
    this.debug = { rpm: 0, load: 0, voices: [] };
    if (this.ctx) this.out = new Output(this.ctx);
    // hear the car's contacts (physics/world.js reports them to car.contact after each step), on
    // top of whatever else listens there (the driver's animations do too)
    if (this.knocks && typeof this.car.contact === 'function') {
      const car = this.car;
      const base = car.contact;
      const own = Object.prototype.hasOwnProperty.call(car, 'contact');
      const self = this;
      const hook = function (other, normal, speed) {
        const result = base.call(this, other, normal, speed);
        self.#touch(other, normal, speed);
        return result;
      };
      car.contact = hook;
      this.restoreContact = () => {
        if (car.contact !== hook) return;          // someone listens on top of this: leave them be
        if (own) car.contact = base;
        else delete car.contact;
      };
    }
  }

  /** Once a frame, after the physics has stepped (the car's contacts are in) and before the
   * power-ups' effects clear them. */
  update(dt) {
    if (this.ownEngine) this.engineState.update(dt);
    if (!this.ctx) return;
    const listener = this.race.sounds?.listener ?? { p: [0, 0, 0], right: [1, 0, 0] };
    const locked = soundLocked();
    const effects = volume('effects');
    this.#engine(dt, listener, locked, effects);
    if (this.knocks) this.#knocks(listener, locked, effects);
    else this.touches.clear();
    this.#water(dt);
    for (const shot of this.shots) {
      if (shot.voice.ended) {
        shot.out.dispose();
        this.shots.delete(shot);
        continue;
      }
      const where = typeof shot.where === 'function' ? shot.where() : shot.where;
      const p = place(listener, where, shot.info.minDistance, shot.info.maxDistance);
      shot.out.set(locked ? 0 : p.gain * effects, p.pan);
    }
  }

  // ---- the engine -------------------------------------------------------------------------------

  #engine(dt, listener, locked, effects) {
    const e = this.engine;
    if (!e) return;
    const { rpm, load } = this.engineState;
    const p = place(listener, this.car.P, e.minDistance, e.maxDistance);
    this.out.set(locked ? 0 : p.gain * effects, p.pan);
    // the loops around the rpm and load; under the lowest recorded rpm it fades out with the rpm
    // (FMOD's engines are silent at 0 rpm)
    const low = e.rpms[0];
    const fade = rpm < low ? Math.max(0, rpm / low) : 1;
    const wanted = new Map();
    for (const [l, wl] of around(e.loads, load)) {
      for (const [r, wr] of around(e.rpms, rpm)) {
        const w = wl * wr * fade;
        if (w > 1e-3) wanted.set(`${l},${r}`, { l, r, w });
      }
    }
    this.debug.rpm = rpm;
    this.debug.load = load;
    this.debug.gain = locked ? 0 : p.gain * effects;
    this.debug.voices = [];
    for (const [key, want] of wanted) {
      let voice = this.voices.get(key);
      const rate = Math.min(MAX_RATE, Math.max(MIN_RATE, Math.max(rpm, low * 0.5) / e.rpms[want.r]));
      if (!voice && !locked) {
        const c = ready(e.files[want.l][want.r]);
        if (c) {
          voice = new Voice(this.ctx, c, this.out.gain, { loop: true, offset: Math.random() * (c.end - c.start), rate });
          this.voices.set(key, voice);
        } else track(e.files[want.l][want.r], e.seconds[want.l][want.r]);
      }
      this.debug.voices.push({ rpm: e.rpms[want.r], load: e.loads[want.l], gain: +want.w.toFixed(3), rate: +rate.toFixed(3), playing: !!voice });
      if (!voice) continue;
      voice.silent = 0;
      voice.set(want.w, rate);
    }
    for (const [key, voice] of this.voices) {
      if (wanted.has(key)) continue;
      voice.set(0);
      voice.silent += dt;
      if (voice.silent > IDLE_STOP || voice.ended) {
        voice.stop();
        this.voices.delete(key);
      }
    }
  }

  // ---- knocks and scrapes -------------------------------------------------------------------------

  #touch(other, normal, closing) {
    const t = this.touches.get(other);
    if (!t) this.touches.set(other, { closing, normal });
    else if (closing > t.closing) {
      t.closing = closing;
      t.normal = normal;
    }
  }

  /** The surface of what the car touches: another car's (CarDB Surface Type, Metal), or the
   * track's under the touch (a ray from the car's middle towards it); null when neither (a prop). */
  #surface(other, normal) {
    if (other) return other.racer ? this.rules.surfaceType ?? 'Metal' : null;
    const P = this.car.P;
    const reach = Math.hypot(...this.car.halfExtents) + 1;
    const hit = this.race.world?.raycast(P[0], P[1], P[2], -normal[0], -normal[1], -normal[2], reach);
    return hit ? this.race.track?.info.collision?.surfaces?.[hit.surface] ?? null : null;
  }

  #knocks(listener, locked, effects) {
    const car = this.car;
    const now = new Set();
    const impact = this.rules.impact ?? { minSpeed: 2.5, range: 32.5 };
    const full = this.rules.scrape?.fullSpeed ?? 35;
    for (const [other, t] of this.touches) {
      const surface = this.#surface(other, t.normal);
      const key = `${other ? this.race.racers?.indexOf(other.racer) : 'track'}:${surface}`;
      now.add(key);
      const where = car.P;
      // a new touch knocks (0x140182b10): intensity by the closing speed; one that keeps touching
      // only when it closes at full intensity
      const intensity = Math.min(1, Math.max(0, (t.closing - impact.minSpeed) / impact.range));
      if (intensity > 0 && (!this.touched.has(key) || intensity >= 1)) {
        const name = `Collision/Impact/${this.data.impacts?.surfaces?.[surface] ?? 'Generic'}`;
        this.#oneShot(this.data.impacts?.events?.[name], intensity, [...where], listener, locked, effects);
      }
      // and scrapes while it touches (0x140182fd0): the speed they slide past each other
      const v = other?.V ?? [0, 0, 0];
      const speed = Math.min(1, Math.hypot(car.V[0] - v[0], car.V[1] - v[1], car.V[2] - v[2]) / full);
      const name = surface && `Collision/Scrape/${this.data.scrapes?.surfaces?.[surface]}`;
      const info = name && this.data.scrapes?.events?.[name];
      let scrape = this.scrapes.get(key);
      if (!scrape && info && !locked) {
        const c = ready(info.file);
        if (c) {
          const out = new Output(this.ctx);
          scrape = { voice: new Voice(this.ctx, c, out.gain, { loop: true, offset: Math.random() * (c.end - c.start), gain: 1 }), out, info };
          this.scrapes.set(key, scrape);
        }
      }
      if (scrape) {
        const p = place(listener, where, info.minDistance, info.maxDistance);
        scrape.voice.set(curveAt(info.curve, speed, 2), curveAt(info.curve, speed, 1));
        scrape.out.set(locked ? 0 : p.gain * effects, p.pan);
      }
    }
    for (const [key, scrape] of this.scrapes) {
      if (now.has(key)) continue;
      scrape.voice.stop(LET_GO);
      setTimeout(() => scrape.out.dispose(), 200);
      this.scrapes.delete(key);
    }
    this.touched = now;
    this.touches.clear();
  }

  /** One of an event's takes (at random), at `where` (or following it: a function), its gain by
   * the event's parameter curve at `value`. */
  #oneShot(info, value, where, listener, locked, effects) {
    if (!info || locked) return;
    const stem = info.files[Math.floor(Math.random() * info.files.length)];
    const c = ready(stem);
    if (!c) {
      track(stem, 0);
      return;
    }
    const out = new Output(this.ctx);
    const gain = info.gain ? curveAt(info.gain, value) : 1;
    const shot = { voice: new Voice(this.ctx, c, out.gain, { gain }), out, where, info };
    const at = typeof where === 'function' ? where() : where;
    const p = place(listener, at, info.minDistance, info.maxDistance);
    out.gain.gain.value = p.gain * effects;
    out.panner.pan.value = p.pan;
    this.shots.add(shot);
  }

  /** Plays a knock now (for effects that want one): intensity 0..1, a SurfaceTableDB surface. */
  impact(intensity, surface = 'Concrete') {
    const listener = this.race.sounds?.listener ?? { p: [0, 0, 0], right: [1, 0, 0] };
    const name = `Collision/Impact/${this.data.impacts?.surfaces?.[surface] ?? 'Generic'}`;
    if (this.ctx) this.#oneShot(this.data.impacts?.events?.[name], intensity, [...this.car.P], listener, soundLocked(), volume('effects'));
  }

  // ---- water ---------------------------------------------------------------------------------------

  /** Water/Splash (the player's car going into the water: physics/fluids.js frame()'s splash),
   * following the car, louder with `intensity` (0..1). */
  splash(intensity) {
    if (!this.ctx || !(intensity > 0)) return;
    const listener = this.race.sounds?.listener ?? { p: [0, 0, 0], right: [1, 0, 0] };
    this.#oneShot(this.data.water?.splash, intensity, () => this.car.P, listener, soundLocked(), volume('effects'));
  }

  /** Water/BigSplash (any car dropping into the water fast: fluids.js frame()'s bigSplash). */
  bigSplash() {
    if (!this.ctx) return;
    const listener = this.race.sounds?.listener ?? { p: [0, 0, 0], right: [1, 0, 0] };
    this.#oneShot(this.data.water?.bigSplash, 1, () => this.car.P, listener, soundLocked(), volume('effects'));
  }

  /** m^3 of the car under water: its box's share under the surface (the game weighs its fluids
   * hull; a car with physics/fluids.js has it, and says when to splash itself). */
  #underwater() {
    if (this.submerged) return this.submerged(this.car);
    const track = this.race.track;
    if (!track?.underwater) return 0;
    const [hx, hy, hz] = this.car.halfExtents;
    const P = this.car.P;
    const depth = track.underwater(P[0], P[1], P[2] - hz);
    return depth > 0 ? 4 * hx * hy * Math.min(depth, 2 * hz) : 0;
  }

  /** For a car without fluids.js: the splashes worked out here, from its box (0x1400562f0,
   * 0x140056f00; the same rules as fluids.js frame()). */
  #water(dt) {
    if (this.car.fluids || !this.data.water) return;
    const under = this.#underwater();
    const down = -this.car.V[2];                       // into the water (its surface faces up)
    const threshold = this.rules.bounceThreshold ?? 0.1;
    // going in: the player's car, as it goes past Bounce Threshold under water
    if (this.knocks && this.underwater < threshold && threshold <= under) {
      this.splash(Math.min(1, Math.max(0, (down / 10 - 0.2) * 1.25)));
    }
    // dropping in fast: any car
    this.bigSplashWait -= dt;
    if (under > 0 && down > (this.rules.bigSplashThreshold ?? 15) && this.bigSplashWait <= 0) {
      this.bigSplashWait = BIG_SPLASH_GAP;
      this.bigSplash();
    }
    this.underwater = under;
  }

  // ---- the end ---------------------------------------------------------------------------------------

  /** Silences the car (the race is over); update() starts its engine again. */
  stop() {
    for (const voice of this.voices.values()) voice.stop(0.05);
    this.voices.clear();
    for (const scrape of this.scrapes.values()) {
      scrape.voice.stop(LET_GO);
      setTimeout(() => scrape.out.dispose(), 200);
    }
    this.scrapes.clear();
    for (const shot of this.shots) {
      shot.voice.stop();
      shot.out.dispose();
    }
    this.shots.clear();
  }

  dispose() {
    this.stop();
    this.restoreContact?.();
    this.restoreContact = null;
    if (this.out) setTimeout(() => this.out.dispose(), 200);
  }
}
