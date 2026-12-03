// What happens to a car that got hit, effect by effect, as the game's effect classes do it (exe:
// the classes' virtual functions; B_victims spec):
// - Crash (VuCarRagdollEffect: a fireball, firework, homing missile, hydra, scatter shot, death
//   bat, lightning, a fake crate, the roller derby, a toughened car's ram): the car crashes
//   (car-effects.js).
// - Oily tyres (oil slick): the tyres on oil (grip 0.1), the steering twice as quick and wobbling
//   (0.5 either way, a 1 s period) on the ground.
// - Ice (freeze ray): the tyres on ice (grip 0.2), the steering wobbling (a 2 s period), inside an
//   ice cube; hitting something side-on at over 30 mph shatters it into a crash (a wall, a car, a
//   Large prop such as a lamp even as it breaks it; not a prop without a threshold, which lets it
//   through). Its speed is kept.
// - Disco (the disco ball): the driver dances, the steering twice as quick and wobbling.
// - Confusion: after a second's warning (stars round the head), the steering turns the other way.
// - On fire (Rad's fire, lava): the car's velocity times 0.7 a second, every physics step.
// - Flowers (Hula): the velocity times 0.75 a second for the first half second.
// - Splat (chicken crate, tiki curse): only the player's view covered.
// - Earthquake: random sideways kicks of up to 30 mph, five a second, while on the ground; the
//   camera shakes.
// - Spring (spring pad, beach ball, earth strike): up at 50 mph at least.
// - Wrestling (Lucha): up at 50 mph and one turn round on the spot.
// - Tornado: the car spun round on the spot 1, 2 or 3 times (a half, a third, a sixth of the time)
//   at 432 degrees a second with no grip, sliding on.
import { register } from './car-effects.js';
import { CarEffect } from './effect.js';

const MPH = 0.44704;

/** VuCarRagdollEffect (0x1400512b0): the car crashes. */
class Ragdoll extends CarEffect {
  onApply() {
    this.controller.crashRequest = true;
  }
}

/** The chassis' steering error (0x1400588e0) that oil, ice and dancing turn on (onStart / onStop)
 * and set (onApply); several at once share one error, the last one's values. */
function steeringError(effect, db) {
  const e = effect.car.steerError;
  e.factor = db.SteeringFactor ?? 0;
  e.amount = db.SteeringErrorAmount ?? 0;
  e.interval = db.SteeringErrorInterval ?? 0;
}

function startSteeringError(car) {
  if (car.steerError.count === 0) car.steerError.phase = 0;
  car.steerError.count++;
}

/** A surface under all four tyres (0x1400496f0): oil or ice; the last one set stays until all end. */
function startSurface(effect, surface) {
  effect.controller.counts.surface++;
  effect.car.surfaceGrip = effect.race.physicsData.surfaces[surface] ?? null;
}

function stopSurface(effect) {
  if (--effect.controller.counts.surface === 0) effect.car.surfaceGrip = null;
}

/** VuCarOilyTiresEffect. */
class OilyTires extends CarEffect {
  onStart() {
    this.controller.counts.oily++;
    startSurface(this, 'Oil');
    startSteeringError(this.car);
  }

  onApply(db) { steeringError(this, db); }

  onStop() {
    this.controller.counts.oily--;
    stopSurface(this);
    this.car.steerError.count--;
  }
}

/** VuCarFreezeEffect: in an ice cube (drawn by the race) until it melts or shatters. */
class Freeze extends CarEffect {
  onStart() {
    this.controller.counts.frozen++;
    startSurface(this, 'Ice');
    startSteeringError(this.car);
    this.cube = this.race.props?.iceCube(this.racer, this.db.ModelAsset) ?? null;
  }

  onApply(db) { steeringError(this, db); }

  onTick() {
    // a side-on hit harder than ShatterIceThreshold (the car's contact callback 0x140027100) shatters
    // it; a prop without a threshold (body ext 0x1000: race/breakables.js's `soft` touches) doesn't
    const car = this.car;
    const threshold = this.race.physicsData.crash.shatterIceThreshold * MPH;
    const shatters = car.touches.some((t) => !t.other?.soft && t.speed > threshold
      && t.normal[0] * car.R[2] + t.normal[1] * car.R[5] + t.normal[2] * car.R[8] < 0.5);
    if (shatters) {
      this.remaining = 0;
      this.controller.crashRequest = true;
    }
  }

  onStop() {
    this.controller.counts.frozen--;
    stopSurface(this);
    this.car.steerError.count--;
    this.cube?.remove();
  }
}

/** VuCarDiscoEffect: the driver dances; PhysicsDamping (none for the disco ball) slows the car. */
class Disco extends CarEffect {
  onStart(db) {
    startSteeringError(this.car);
    this.dance = this.racer.playDriverClip?.(db.Animation) ?? null;
  }

  onApply(db) {
    this.damping = db.PhysicsDamping ?? 0;
    steeringError(this, db);
  }

  onPhysicsStep(h) {
    if (this.damping) scaleVelocity(this.car, (1 - this.damping) ** h);
  }

  onStop() {
    this.car.steerError.count--;
    this.dance?.stop();
  }
}

/** VuCarConfusionEffect: the steering turned round after StartDelay. */
class Confusion extends CarEffect {
  onStart() { this.controller.counts.confused++; }

  onApply(db) { this.delay = db.StartDelay ?? 0; }

  onTick(dt) {
    this.delay -= dt;
    if (this.delay <= 0) this.car.steerSign = -1;
  }

  onStop() {
    this.car.steerSign = 1;
    this.controller.counts.confused--;
  }
}

/** VuCarOnFireEffect: the driver on fire; the car slowed every physics step. */
class OnFire extends CarEffect {
  onStart(db) {
    this.controller.counts.onFire++;
    this.burn = this.racer.playDriverClip?.(db.Animation) ?? null;
  }

  onApply(db) { this.damping = db.PhysicsDamping ?? 0; }

  onPhysicsStep(h) { scaleVelocity(this.car, (1 - this.damping) ** h); }

  onStop() {
    this.controller.counts.onFire--;
    this.burn?.stop();
  }
}

/** VuCarPlantVictimEffect: slowed for its first PhysicsDuration seconds. */
class PlantVictim extends CarEffect {
  onApply(db) {
    this.damping = db.PhysicsDamping ?? 0;
    this.dampUntil = (db.Duration ?? 0) - (db.PhysicsDuration ?? 0);
  }

  onPhysicsStep(h) {
    if (this.remaining > this.dampUntil) scaleVelocity(this.car, (1 - this.damping) ** h);
  }
}

/** VuCarSplatEffect: only the view covered (the base class's splat). */
class Splat extends CarEffect {}

/** VuCarEarthquakeEffect: sideways kicks while on the ground; the camera shakes. */
class Earthquake extends CarEffect {
  onApply(db) {
    this.frequency = db.ImpulseFrequency ?? 0;
    this.maxKick = (db.MaxImpulse ?? 0) * MPH;
    if (this.racer.player) {
      this.race.chase?.shake({
        magnitude: db.CamShakeMagnitude ?? 0, frequency: db.CamShakeFrequency ?? 0,
        falloff: db.CamShakeFalloffTime ?? 0, priority: db.CamShakePriority ?? 0,
        time: (db.CamShakeFalloffTime ?? 0) + this.remaining,
      });
    }
  }

  onPhysicsStep(h) {
    if (this.racer.remote) return;    // online: another browser's car's kicks come with its states
    if (Math.random() < h * this.frequency && this.car.contacts > 0) {
      const kick = (2 * Math.random() - 1) * this.maxKick;
      const R = this.car.R;
      for (let i = 0; i < 3; i++) this.car.V[i] += R[i * 3] * kick;       // along the car's right
    }
  }

  onStop() {
    if (this.remaining > 0 && this.racer.player) this.race.chase?.shake(null);
  }
}

/** VuCarSpringEffect: up at VerticalSpeed at least. */
class Spring extends CarEffect {
  onApply(db) {
    const v = (db.VerticalSpeed ?? 0) * MPH;
    this.car.kick((V) => { if (V[2] < v) V[2] = v; });
  }
}

/** The tornado's and the wrestler's spin: the car locked to turning about its own up axis, its
 * tyres without grip (one spin at a time; the first effect owns it). */
function startSpin(effect) {
  const c = effect.controller;
  effect.owner = c.counts.yawLock === 0;
  if (!effect.owner) return;
  c.counts.yawLock = 1;
  c.counts.traction++;
  const pose = effect.car.current;
  effect.car.yawLock = { q: [...pose.q], angle: 0, rate: 0 };
}

function stopSpin(effect) {
  if (!effect.owner) return;
  const c = effect.controller;
  c.counts.yawLock = 0;
  if (--c.counts.traction === 0) effect.car.tractionScale = 1;
  effect.car.yawLock = null;
}

/** Turned `angle` of the way round: min(1.2 x elapsed / length, 1) of it, then held. */
function spin(effect, dt, length, turn) {
  const lock = effect.car.yawLock;
  if (!effect.owner || !lock) return;
  effect.elapsed = Math.min(effect.elapsed + dt, length);
  const f = Math.min((1.2 * effect.elapsed) / length, 1);
  const angle = f * turn;
  lock.rate = dt > 0 ? (angle - lock.angle) / dt : 0;
  lock.angle = angle;
  if (effect.elapsed >= length) {
    effect.car.yawLock = null;
    effect.owner = false;
    effect.controller.counts.yawLock = 0;
    if (--effect.controller.counts.traction === 0) effect.car.tractionScale = 1;
  }
}

/** VuCarTornadoEffect: 1, 2 or 3 turns (Turns, picked evenly), a second each. */
class Tornado extends CarEffect {
  onStart() { startSpin(this); }

  onApply(db) {
    const turns = db.Turns ?? [1];
    const count = turns[Math.floor(Math.random() * turns.length)];
    const most = turns[turns.length - 1];
    this.length = (count * (db.Duration ?? 0)) / most;
    this.turn = count * 2 * Math.PI;
    this.remaining = this.length;
    this.elapsed = 0;
    if (this.owner) this.car.tractionScale = 0;
  }

  onTick(dt) { spin(this, dt, this.length, this.turn); }

  onStop() { stopSpin(this); }
}

/** VuCarWrestlingVictimEffect: thrown up and turned round once (Rotation) over Duration. */
class WrestlingVictim extends CarEffect {
  onStart() { startSpin(this); }

  onApply(db) {
    if (this.owner) {
      this.length = db.Duration ?? 0;
      this.turn = ((db.Rotation ?? 0) * Math.PI) / 180;
      this.elapsed = 0;
      this.car.tractionScale = 0;
    }
    const v = (db.VerticalSpeed ?? 0) * MPH;
    this.car.kick((V) => { V[2] = v; });
  }

  onTick(dt) { spin(this, dt, this.length, this.turn); }

  onStop() { stopSpin(this); }
}

/** The car's velocity times k (between the physics' own forces and Bullet's step). */
function scaleVelocity(car, k) {
  for (let i = 0; i < 3; i++) car.V[i] *= k;
}

register({
  VuCarRagdollEffect: Ragdoll,
  VuCarOilyTiresEffect: OilyTires,
  VuCarFreezeEffect: Freeze,
  VuCarDiscoEffect: Disco,
  VuCarConfusionEffect: Confusion,
  VuCarOnFireEffect: OnFire,
  VuCarPlantVictimEffect: PlantVictim,
  VuCarSplatEffect: Splat,
  VuCarEarthquakeEffect: Earthquake,
  VuCarSpringEffect: Spring,
  VuCarTornadoEffect: Tornado,
  VuCarWrestlingVictimEffect: WrestlingVictim,
});
