// A car's power-up effects, kept as the game's VuCarEffectController keeps them (exe 0x140059bd0,
// 0x140059940, 0x140059ef0), and the crash the hits cause (VuCarEntity's tick, 0x140028f70):
// - An effect is applied by its CarEffectDB name. The car holds one effect of each kind (the
//   entry's Type): a second hit of the same kind re-applies the one it has (its ReapplyType
//   decides how), with the new entry's values.
// - While the car has a shield (or is toughened, a ghost, a police car...), effects marked
//   Blockable glance off. A car that has finished takes none.
// - Missiles and things on the track hit through the car's "hit by missile" (hit()): a car that
//   is crashed, or a ghost after being put back, can't be hit.
// - A hit that crashes the car (the ragdoll effects): the next frame it is kicked up and flipped
//   (ConstantDB Car Hollywood velocities: 10 to 20 mph up, 360 to 720 degrees a second nose
//   down), its driver thrown out; it can't drive or use power-ups. After CrashRecoveryTime (2 s)
//   it is put back on the track, every effect ends, and it is a ghost for 3 s: it blinks, passes
//   through the other cars and can't take crates or be hit.
// - Online (race/net-race.js), each browser says what its own cars get: an effect applied to one
//   of them goes to the others with what it chose (the car a shot flies at, its random numbers),
//   and so does its end. Another browser's car gets effects only that way; its crash, its being
//   put back and its ghost come with its states.
const EFFECTS = {};                  // Type -> class, filled by the effect modules

/** Makes effect classes known by their CarEffectDB Type. */
export function register(classes) {
  Object.assign(EFFECTS, classes);
}

const MPH = 0.44704;
const DEG = Math.PI / 180;

export class CarEffects {
  constructor(race, racer) {
    this.race = race;
    this.racer = racer;
    this.car = racer.physics;
    this.active = new Map();         // Type -> effect
    // the controller's counters (0x30..0x60): what the car's other parts ask
    this.counts = { oily: 0, shield: 0, smash: 0, nitro: 0, traction: 0, yawLock: 0, frozen: 0, onFire: 0,
      confused: 0, lowGravity: 0, ghost: 0, surface: 0 };
    this.smashEffect = '';           // what a car it touches gets, while smash > 0
    this.crashRequest = false;
    this.crashTime = 0;
    this.ghostTime = 0;              // after being put back
    this.ghostRef = 0;               // the Skeleton's ghost (and the put-back one) drive through cars
    this.control = null;             // (input) => input: remote controlled
    this.choices = null;             // online: what an effect being applied chose (pick, random)
    this.car.onStep = (h) => { for (const e of this.active.values()) e.onPhysicsStep(h); };
  }

  get crashed() { return this.car.crashed; }
  /** Put back after a crash and blinking: can't be hit (the car's ghost flag; online, another
   * browser's car's comes with its states). */
  get ghost() { return this.ghostTime > 0 || (!!this.racer.remote && !!this.racer.netGhost); }
  /** Can't be hit or aimed at: put back, or the Skeleton's ghost (projectiles skip it); online,
   * out of the race (its player left). */
  get untouchable() { return this.ghost || this.counts.ghost > 0 || !!this.racer.gone; }
  /** Passes through the other cars and what lies on the track. */
  get passing() { return this.ghostRef > 0 || this.ghost || !!this.racer.gone; }
  /** The car can't be driven or use power-ups (the game's input lock). */
  get disabled() { return this.car.crashed; }

  has(type) { return this.active.has(type); }

  /** Applies a CarEffectDB effect (0x140059bd0). attacker: the racer whose power-up it is.
   * Online, net: the 'fx' event of another browser's car (that browser has already decided it
   * takes it: no shield or finish stops it here; what it chose comes with it). */
  apply(name, attacker = null, net = null) {
    if (this.racer.remote && !net) return false;
    const db = this.race.rules.effects[name];
    if (!db) return false;
    if (!net && this.counts.shield && db.Blockable) return false;
    if (!net && this.racer.state.finished !== null) return false;
    const Kind = EFFECTS[db.Type];
    if (!Kind) return false;
    let effect = this.active.get(db.Type);
    if (effect?.reapply === 'Ignore') {
      effect.attacker = attacker;
      return true;
    }
    const fresh = !effect || effect.name !== name;
    const outer = this.choices;
    const choices = net ? { targets: [...(net.targets ?? [])], rand: [...(net.rand ?? [])], replay: true } : { targets: [], rand: [] };
    this.choices = choices;
    // online, another browser's car (its copy runs on its physics here): the effect's kick (a
    // spring, a boost's push) comes with its states, late; kicked here as well it would go twice
    if (net) this.car.noKick = true;
    try {
      if (!effect) {
        effect = new Kind(this, name, db);
        effect.attacker = attacker;
        this.active.set(db.Type, effect);
        effect.create(db, name);
        effect.apply(db);
      } else {
        effect.attacker = attacker;
        effect.name = name;
        effect.apply(db);
      }
    } finally {
      this.choices = outer;
      this.car.noKick = false;
    }
    // online: the others play it too (another car's thing applying it again and again, a plant's
    // every frame the car is in it: twice a second at most)
    const online = this.race.net;
    if (!net && online && (fresh || !attacker || choices.targets.length || this.race.clock - (effect.sentAt ?? -1) > 0.5)) {
      effect.sentAt = this.race.clock;
      online.effect(this.racer, name, attacker, choices);
    }
    return true;
  }

  /** The car an effect goes for (or null), as choose() finds it; online another browser's car's
   * effect goes for the one its own browser chose, so a shot flies at the same car everywhere. */
  pick(choose) {
    const c = this.choices;
    if (c?.replay) return this.race.net?.racer(c.targets.shift()) ?? null;
    const target = choose();
    c?.targets.push(target?.netId ?? null);
    return target;
  }

  /** A random number (0..1) for an effect: online, the same in every browser. */
  random() {
    const c = this.choices;
    if (c?.replay && c.rand.length) return c.rand.shift();
    const r = Math.round(Math.random() * 1e4) / 1e4;
    c?.rand.push(r);
    return r;
  }

  /** Online: another browser's car's effect ended there (m: its 'end' event). */
  end(type, m = {}) {
    const effect = this.active.get(type);
    if (!effect) return;
    effect.onNetEnd?.(m);
    this.active.delete(type);
    effect.stop();
  }

  /** Passing through the other cars and dropped things (the ghosts' collision mask), or not. */
  updateGhost() {
    if (this.racer.remote) return;             // online: another browser's car's comes with its states
    this.race.world.setGroup(this.car.body, this.ghostRef > 0 || this.ghostTime > 0 ? 'ghost' : 'car');
  }

  /** The car's "hit by missile" (0x140027730): nothing while crashed or a ghost. */
  hit(name, attacker = null) {
    if (this.car.crashed || this.ghost) return false;
    return this.apply(name, attacker);
  }

  /** Each frame: what the car touched, the effects, then the crash and the ghost. */
  tick(dt) {
    if (this.racer.remote) {
      // online, another browser's car: its effects play here and end when its browser says (a
      // long way past their time, here too); it crashes, blinks and is put back with its states
      for (const [type, effect] of this.active) {
        effect.tick(dt);
        if (effect.remaining < -10) this.end(type);
      }
      this.crashRequest = false;
      this.crashTime = this.car.crashed ? this.crashTime + dt : 0;   // for its face spinning on the lap line
      this.car.touches.length = 0;
      return;
    }
    // a car that touches a smashing one (toughness, Lucha, Roller) gets its smash effect, the
    // smasher its originator (0x140027100, 0x140028f70); a nitro car touching anything side-on crashes
    let smasher = null;
    for (const touch of this.car.touches) {
      const other = touch.other?.racer;
      if (other && other.effects.counts.smash > 0 && !this.crashRequest && !this.car.crashed) smasher = other;
    }
    if (smasher) this.apply(smasher.effects.smashEffect, smasher);
    // online, smashing into another browser's car: its browser gives it the smash (fair hits)
    if (this.counts.smash > 0 && this.race.net) {
      for (const touch of this.car.touches) {
        const other = touch.other?.racer;
        if (other?.remote && !other.effects.untouchable && !other.physics.crashed) this.race.net.claim(other, this.racer, this.smashEffect);
      }
    }
    if (this.counts.nitro > 0 && this.car.impact) this.crashRequest = true;
    for (const [type, effect] of this.active) {
      if (!effect.tick(dt)) {
        this.active.delete(type);
        effect.stop();
        this.race.net?.ended(this.racer, type, effect.netEnd?.());
      }
    }
    // a crash starts (0x140028f70): kicked up and flipped, in the car's own axes
    if (this.crashRequest) {
      if (!this.car.crashed) {
        const c = this.race.physicsData.crash;
        const between = (a, b) => a + (b - a) * Math.random();
        const dv = [0, 1, 2].map((i) => between(c.minLinVel[i], c.maxLinVel[i]) * MPH);
        const dw = [0, 1, 2].map((i) => between(c.minAngVel[i], c.maxAngVel[i]) * DEG);
        this.car.kick((V, W) => {
          const R = this.car.R;
          for (let i = 0; i < 3; i++) {
            V[i] += R[i * 3] * dv[0] + R[i * 3 + 1] * dv[1] + R[i * 3 + 2] * dv[2];
            W[i] += R[i * 3] * dw[0] + R[i * 3 + 1] * dw[1] + R[i * 3 + 2] * dw[2];
          }
        });
        this.race.crashDriver?.(this.racer);
      }
      this.crashRequest = false;
      this.car.crashed = true;
    }
    this.crashTime = this.car.crashed ? this.crashTime + dt : 0;
    if (this.car.crashed && !this.ghost && this.crashTime > this.race.physicsData.recovery.crashTime) {
      this.race.recover(this.racer, 'crashed');
    }
    // the ghost after being put back (0x14002a090): it blinks every tenth of a second
    if (this.ghostTime > 0) {
      this.ghostTime -= dt;
      this.racer.hidden = (Math.round(this.ghostTime * 10) & 1) === 1;
      if (this.ghostTime <= 0) {
        this.racer.hidden = false;
        this.updateGhost();
      }
    }
    this.car.touches.length = 0;
  }

  /** Put back on the track (after a crash, or fallen off, stuck, upside down...): every effect
   * ends (0x140059ef0), the crash is over and it is a ghost for a while. */
  reset() {
    for (const effect of this.active.values()) effect.stop(true);
    this.active.clear();
    this.crashRequest = false;
    if (this.racer.remote) return;             // online: another browser's car is put back there
    this.car.crashed = false;
    this.crashTime = 0;
    this.ghostTime = Math.max(this.ghostTime, this.race.physicsData.crash.ghostTime);
    this.updateGhost();
    this.race.net?.reset(this.racer);
  }

  /** Every effect gone (the race is over). */
  dispose() {
    for (const effect of this.active.values()) effect.stop(true);
    this.active.clear();
    this.car.onStep = null;
  }
}

