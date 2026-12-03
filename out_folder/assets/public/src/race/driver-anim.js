// A racer's driver animation, run the way the game's VuDriverEntity runs it (the Windows exe:
// tick 0x14003ef00, pose 0x14003f820, states and transitions 0x140042090, DriverDB "Default"
// Animations and Timers; spec: scratchpad specs2/driver.md).
// - The base pose is TurnLR (5 frames: full left, centre, full right), never played but scrubbed:
//   its time is (s / 2 + 1/2) x its length, s the steering the driver gives the car (-1..1, + right;
//   the raw input: the hands follow the stick even when a confusion turns the car the other way),
//   eased by a critically damped spring at 20 a second. Its middle frame is the driving pose, the
//   same as Driving_Idle, so the game plays no idle clip in a race.
// - One-shots (a state machine; each one's clip picked at random from its DriverDB list, played
//   once over TurnLR, faded in, then dropped at its last frame, which is the driving pose again):
//     Start          Race_Start_01/02            when the intro ends (the countdown starts), no fade
//     ImpactForward  Driving_ImpactForward       a hit this frame: the car's velocity changed by
//                                                more than 10 mph, not straight forward; fade 0.1 s
//     Happy          Driving_Passing_01/02       it just moved up one place past a car within 10 m,
//                                                and 5 s since the last Happy; fade 0.25 s
//     Angry          Driving_Passed_01/02        it touched another car, 5 s since the last Angry
//     Win / Finish / Lose  Race_Win_01..03, Race_Neutral_01/02, Race_Lose_01/02: crossing the
//                                                line 1st / 2nd-3rd / 4th or worse; fade 0.25 s
//   Each fires only from driving (not over another one-shot); after one, the steering eases back
//   in from the centre.
// - The power-ups' driver animations (CarEffectDB Animation: the Disco dance, the burning) loop on
//   top of everything, fading in and out at 4 a second; a new one fades the others out.
// - A crash throws the driver out (ragdoll.js): nothing plays until it is back in the seat, then it
//   drives again (no one-shot left over).
// The racer's mixer does the drawing (racer.sync); this sets its actions' weights and TurnLR's time.
import * as THREE from 'three';
import { smoothCD } from './smooth.js';

/** DriverDB "Default" Animations and Timers (no driver has its own). */
export const DRIVER_DB = {
  Animations: {
    Turn: 'Character/DriverA/TurnLR',
    Start: ['Character/DriverA/Race_Start_01', 'Character/DriverA/Race_Start_02'],
    Happy: ['Character/DriverA/Driving_Passing_01', 'Character/DriverA/Driving_Passing_02'],
    Angry: ['Character/DriverA/Driving_Passed_01', 'Character/DriverA/Driving_Passed_02'],
    Win: ['Character/DriverA/Race_Win_01', 'Character/DriverA/Race_Win_02', 'Character/DriverA/Race_Win_03'],
    Lose: ['Character/DriverA/Race_Lose_01', 'Character/DriverA/Race_Lose_02'],
    Finish: ['Character/DriverA/Race_Neutral_01', 'Character/DriverA/Race_Neutral_02'],
    ImpactForward: ['Character/DriverA/Driving_ImpactForward'],
  },
  Timers: { Angry: 5, Happy: 5 },
};

const STEER_OMEGA = 20;          // the steering's SmoothCD rate (0x14003f251)
const EFFECT_RATE = 4;           // an effect animation's weight up or down per second (0x14003f159)
const PASS_DISTANCE = 10;        // m: how close the car just passed must be (0x14003f438)
const IMPACT_DV = 4.4704;        // m/s (10 mph) of velocity change in a frame (0x14003fdc0)
const IMPACT_COS = 0.7071;       // ...pointing within 45 degrees of the car's forward axis doesn't count (0x14003fdf2)
const EPSILON = 1.1920929e-7;
const INTRO = new Set(['loading', 'ready', 'intro']);   // the race phases before IntroDone

// the one-shot states (0x140042090): their DriverDB list and fade-in (0x14003dc50..0x14003dd20)
const ONE_SHOTS = {
  start: ['Start', 0],
  impact: ['ImpactForward', 0.1],
  happy: ['Happy', 0.25],
  angry: ['Angry', 0.25],
  win: ['Win', 0.25],
  lose: ['Lose', 0.25],
  finish: ['Finish', 0.25],
};

export class DriverAnimator {
  /** racer: a Racer (mixer, clips, idle; physics once attached). db: DriverDB-shaped overrides of
   * DRIVER_DB ({ Animations, Timers }). random: () => [0, 1), for the clips' random picks. */
  constructor(racer, db = null, { random = Math.random } = {}) {
    this.racer = racer;
    this.mixer = racer.mixer ?? null;
    this.random = random;
    this.clips = racer.clips ?? [];
    const animations = { ...DRIVER_DB.Animations, ...db?.Animations };
    this.timers = { ...DRIVER_DB.Timers, ...db?.Timers };
    this.lists = {};
    for (const [key] of Object.values(ONE_SHOTS)) {
      this.lists[key] = [animations[key] ?? []].flat().map((name) => this.#clip(name)).filter(Boolean);
    }
    // TurnLR: always on, never advanced by the mixer (the game's time factor 0)
    const turn = this.#clip(animations.Turn);
    this.turn = turn && this.mixer ? this.mixer.clipAction(turn) : null;
    if (this.turn) {
      this.turn.reset();
      this.turn.setLoop(THREE.LoopOnce, 1);
      this.turn.timeScale = 0;
      this.turn.time = turn.duration / 2;
      this.turn.setEffectiveWeight(1);
      this.turn.play();
      racer.idle?.stop();            // no idle clip in a race: TurnLR's middle frame is that pose
    }
    // the power-ups' animations (racer.playDriverClip's callers: effects/victims.js) come here
    this.originalPlayDriverClip = racer.playDriverClip;
    this.playDriverClip = (name) => this.playEffect(name);
    racer.playDriverClip = this.playDriverClip;

    this.state = 'intro';            // intro, start, drive, impact, happy, angry, win, lose, finish, ragdoll
    this.pulses = new Set();         // the game's one-frame conditions, seen by the next update
    this.started = false;            // IntroDone when no race phase is given
    this.happyTimer = 0;             // HappyTimerExp / AngryTimerExp: <= 0
    this.angryTimer = 0;
    this.steer = { value: 0, velocity: 0 };
    this.one = null;                 // the one-shot playing: { action, name, blend, rate, done }
    this.effects = [];               // { id, active, weight, action, clip }
    this.effectIds = 0;
    this.pool = new Map();           // clip -> its actions (a restarted effect gets a fresh copy)
    this.previousV = null;
    this.previousPlace = 0;
    this.wasThrown = false;
    this.wasFinished = null;
    this.touchedAny = false;         // since the last update: any contact of the car's body
    this.touchedCar = false;         // ...with another car
    this.hooked = null;              // the car whose contacts are watched
  }

  // ---- what the race tells it (all optional: update() finds these out itself) --------------------

  /** The intro is over (the countdown starts): IntroDone. update() does it from `phase` too. */
  start() { this.started = true; }

  /** Crossing the line in `place` (0x14003fbb0): 1 Win, 2-3 Finish, else Lose. */
  finish(place) { this.pulses.add(place === 1 ? 'won' : place >= 2 && place <= 3 ? 'finished' : 'lost'); }

  /** It just passed a car (PassedCar): Happy if driving and 5 s since the last. */
  passing() { this.pulses.add('passedCar'); }

  /** It touched another car (CollidedWithCar): Angry if driving and 5 s since the last. */
  collided() { this.pulses.add('collidedWithCar'); }

  /** A hard hit (CollisionFront): ImpactForward if driving. */
  impact() { this.pulses.add('collisionFront'); }

  /** Plays a CarEffectDB Animation (VuDriverEntity 0x14003fe90) until stopped: it loops, fading in
   * over 0.25 s and the ones playing out. Returns { stop() } (fades it out), or null when the
   * driver model hasn't that clip. racer.playDriverClip comes here. */
  playEffect(name) {
    const clip = this.#clip(name);
    if (!clip || !this.mixer) return null;
    for (const e of this.effects) e.active = false;
    const action = this.#effectAction(clip);
    action.reset();
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.timeScale = 1;
    action.setEffectiveWeight(0);
    action.play();
    const entry = { id: ++this.effectIds, active: true, weight: 0, action, clip };
    this.effects.push(entry);
    return { stop: () => { entry.active = false; } };
  }

  // ---- each frame ----------------------------------------------------------------------------------

  /** One frame of the game's driver tick, after the physics step and the places, before the
   * racers are drawn (racer.sync runs the mixer).
   * phase: the race's phase (IntroDone once past 'intro'); order: the racers, leader first (their
   * places: PassedCar, and the place at the finish); steering: the steering the driver gives
   * (default: the car's input, physics.input.steering). */
  update(dt, { phase, order, steering } = {}) {
    const racer = this.racer;
    const car = racer.physics ?? null;
    this.#hook(car);
    this.happyTimer -= dt;
    this.angryTimer -= dt;
    // what happened since the last frame: the crash (StartRagdoll), back in the seat (Recovered),
    // another car touched (CollidedWithCar, the car's tick 0x140029631), the one-shot's end (AnimDone),
    // the finish (DriverWon / DriverFinished / DriverLost)
    const thrown = !!racer.ragdolled;
    if (thrown && !this.wasThrown) this.pulses.add('startRagdoll');
    if (!thrown && this.wasThrown) this.pulses.add('recovered');
    this.wasThrown = thrown;
    if (this.touchedCar) this.pulses.add('collidedWithCar');
    const one = this.one;
    if (one && !one.done && one.action.time >= one.action.getClip().duration - 1e-6) {
      one.done = true;
      this.pulses.add('animDone');
    }
    const place = order ? order.indexOf(racer) + 1 : 0;
    const finished = racer.state?.finished ?? null;
    if (finished !== null && this.wasFinished === null && place > 0) this.finish(place);
    this.wasFinished = finished;
    const introDone = phase !== undefined ? !INTRO.has(phase) : this.started;

    this.#transitions(introDone);
    this.#blend(dt, steering ?? car?.input?.steering ?? 0);

    // after the state machine, seen next frame as the game's are: a hard hit (0x14003fd60) and a
    // car just passed (0x14003f3d0)
    if (car) {
      const V = car.V;
      const p = this.previousV;
      if (p && this.touchedAny) {
        const dv = [V[0] - p[0], V[1] - p[1], V[2] - p[2]];
        const size = Math.hypot(dv[0], dv[1], dv[2]);
        const Y = car.Y;
        if (size > IMPACT_DV && (dv[0] * Y[0] + dv[1] * Y[1] + dv[2] * Y[2]) / size < IMPACT_COS) this.pulses.add('collisionFront');
      }
      this.previousV = [V[0], V[1], V[2]];
    }
    if (place > 0) {
      if (place === this.previousPlace - 1) {
        const passed = order[this.previousPlace - 1];      // the car now in its old place
        const a = car?.P;
        const b = passed?.physics?.P;
        if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < PASS_DISTANCE) this.pulses.add('passedCar');
      }
      this.previousPlace = place;
    }
    this.touchedAny = false;
    this.touchedCar = false;
  }

  /** Lets go of the mixer's actions and hands the racer back its idle and playDriverClip. */
  dispose() {
    for (const e of this.effects) e.action.stop();
    this.effects.length = 0;
    this.#stopOne();
    this.turn?.stop();
    if (this.racer.playDriverClip === this.playDriverClip) this.racer.playDriverClip = this.originalPlayDriverClip;
    if (this.turn) this.racer.idle?.reset().play();
    this.#hook(null);
  }

  /** For the console: the state, the eased steering and the weights. */
  get info() {
    return {
      state: this.state,
      steer: +this.steer.value.toFixed(3),
      one: this.one && { clip: this.one.action.getClip().name, t: +this.one.action.time.toFixed(2), w: +this.one.action.getEffectiveWeight().toFixed(2) },
      turn: this.turn && { t: +this.turn.time.toFixed(4), w: +this.turn.getEffectiveWeight().toFixed(2) },
      effects: this.effects.map((e) => ({ clip: e.clip.name, active: e.active, w: +e.weight.toFixed(2) })),
      happyTimer: +this.happyTimer.toFixed(2),
      angryTimer: +this.angryTimer.toFixed(2),
    };
  }

  // ---- inside ---------------------------------------------------------------------------------------

  /** The state machine (VuFSM tick 0x140296d20): the first transition out of the state whose
   * condition holds, then this frame's one-frame conditions are gone. */
  #transitions(introDone) {
    const p = this.pulses;
    let next = null;
    if (p.has('startRagdoll')) next = 'ragdoll';            // from any state, first
    else if (this.state === 'intro') { if (introDone) next = 'start'; }
    else if (this.state === 'drive') {
      if (p.has('won')) next = 'win';
      else if (p.has('lost')) next = 'lose';
      else if (p.has('finished')) next = 'finish';
      else if (p.has('collisionFront')) next = 'impact';
      else if (p.has('passedCar') && this.happyTimer <= 0) next = 'happy';
      else if (p.has('collidedWithCar') && this.angryTimer <= 0) next = 'angry';
    } else if (this.state === 'ragdoll') { if (p.has('recovered')) next = 'drive'; }
    else if (p.has('animDone')) next = 'drive';              // the one-shots
    p.clear();
    if (next) this.#enter(next);
  }

  #enter(state) {
    this.state = state;
    if (state === 'drive') {
      // 0x1400425b0: the one-shot dropped at once; the steering eases in again from the centre
      this.#stopOne();
      this.steer.value = 0;
      this.steer.velocity = 0;
      return;
    }
    if (state === 'ragdoll') return;                         // ragdoll.js throws the driver
    const [list, fade] = ONE_SHOTS[state];
    this.#playOne(list, fade);
    if (state === 'happy') this.happyTimer = this.timers.Happy;
    if (state === 'angry') this.angryTimer = this.timers.Angry;
  }

  /** 0x1400427f0: one of the list's clips at random, from its start, faded in over `fade` seconds
   * (at once when 0); an empty list ends the state straight away. */
  #playOne(list, fade) {
    this.#stopOne();
    const clips = this.lists[list];
    if (!clips.length) {
      this.pulses.add('animDone');
      return;
    }
    const clip = clips[Math.min(clips.length - 1, Math.floor(this.random() * clips.length))];
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;               // held on its last frame until the state ends
    action.timeScale = 1;
    action.setEffectiveWeight(0);
    action.play();
    this.one = { action, name: list, blend: fade > EPSILON ? 0 : 1, rate: fade > EPSILON ? 1 / fade : 0, done: false };
  }

  #stopOne() {
    this.one?.action.stop();
    this.one = null;
  }

  /** The weights (0x14003f141..0x14003f32b): the effect animations first, what they leave to the
   * one-shot by its fade, the rest to TurnLR at the eased steering. */
  #blend(dt, target) {
    let sum = 0;
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.weight = e.active ? Math.min(1, e.weight + EFFECT_RATE * dt) : Math.max(0, e.weight - EFFECT_RATE * dt);
      if (!e.active && e.weight < EPSILON) {
        e.action.stop();
        this.effects.splice(i, 1);
        continue;
      }
      e.action.setEffectiveWeight(e.weight);
      sum += e.weight;
    }
    let rest = Math.max(0, 1 - sum);
    const one = this.one;
    if (one) {
      one.blend = Math.min(1, one.blend + dt * one.rate);
      one.action.setEffectiveWeight(one.blend * rest);
      rest *= 1 - one.blend;
    }
    const s = smoothCD(this.steer, Math.max(-1, Math.min(1, target)), dt, STEER_OMEGA);
    if (this.turn) {
      const length = this.turn.getClip().duration;
      this.turn.setEffectiveWeight(rest);
      this.turn.time = Math.max(0, Math.min(length, (s * 0.5 + 0.5) * length));
    }
  }

  /** An action for an effect clip not in use (the game makes a new control for each play). */
  #effectAction(clip) {
    let actions = this.pool.get(clip);
    if (!actions) this.pool.set(clip, (actions = []));
    let action = actions.find((a) => !this.effects.some((e) => e.action === a));
    if (!action) {
      action = this.mixer.clipAction(actions.length ? clip.clone() : clip);
      actions.push(action);
    }
    return action;
  }

  /** The driver model's clip for a game animation name ("Character/DriverA/TurnLR" -> TurnLR). */
  #clip(name) {
    if (!name) return null;
    const last = name.split('/').pop();
    return this.clips.find((c) => c.name === last) ?? this.clips.find((c) => name.endsWith(c.name)) ?? null;
  }

  /** Watches the car's body contacts (world.js calls car.contact() for each after every step): any
   * contact, and whether one was another car (a car's physics has .racer). */
  #hook(car) {
    if (this.hooked === car) return;
    if (this.hooked && this.unhook) this.unhook();
    this.hooked = car;
    this.unhook = null;
    if (!car || typeof car.contact !== 'function') return;
    const original = car.contact;
    const self = this;
    const watch = function (other, normal, speed) {
      self.touchedAny = true;
      if (other?.racer && other.racer !== self.racer) self.touchedCar = true;
      return original.call(this, other, normal, speed);
    };
    car.contact = watch;
    this.unhook = () => {
      if (car.contact === watch) {
        if (Object.prototype.hasOwnProperty.call(car, 'contact') && original === Object.getPrototypeOf(car).contact) delete car.contact;
        else car.contact = original;
      }
    };
  }
}
