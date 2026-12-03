// What the power-ups leave on the track, as the game's drop effects and the entities they make do
// it (exe; D_drops spec). Game axes (X right, Y forward, Z up).
// - Dropped behind the car: a spring, a fake crate, a chicken or mystery crate stand on the ground
//   under the back of the car (a ray 5 m down; no ground, nothing dropped). The oil slick goes under
//   the car's middle. The car that dropped one can't set it off for 5 s.
// - Oil slick: a 4 x 4 m slick on the ground; the first car to drive over it with a wheel on the
//   ground gets oily tyres, and the slick is gone.
// - Spring: the first car into it (a cylinder 1.1 m round, 2 m high) is thrown up at 50 mph; the
//   spring springs and fades away.
// - Fake crate: looks like a power-up crate; the first car into it crashes.
// - Chicken / mystery crate: the car that breaks it is slowed (PropDB Speed Penalty, less for a
//   tougher car, none with toughness) and gets its effect (the mystery crate one of six at random);
//   the crate flies apart. Explosions and missiles break crates too, giving nothing. A crate's body
//   (group 0x100) counts for the car's own contact rules: a car with TNT touching it side-on
//   crashes, a frozen one hitting it side-on at over 30 mph shatters (0x140027100).
// - Beach balls (BeachBro): 20 thrown backwards (75 degrees either side) at 40 mph and 10 fired
//   forwards (10 degrees either side) at 150 mph over 2 s, each with the car's own velocity; real
//   balls that bounce about for 10 s. A car one touches is thrown up at 50 mph (not blockable); the
//   thrower is safe from its own for 5 s.
// - Plants (Hula's flowers, Rad's fire): 5 s of boost (+50 mph, twice the drive) and twice the grip,
//   planting up to 40 on the ground behind, at most 8 a second and 2 m apart. Each lasts 10 s
//   (fading the last second) and keeps catching any other car touching it; the planter never.
// Cars that are ghosts pass through all of these but the fake crate.
import * as THREE from 'three';
import { register } from './effects/car-effects.js';
import { CarEffect } from './effects/effect.js';
import { basis } from './props.js';

const MPH = 0.44704;
const DEG = Math.PI / 180;
const IMMUNE = 5;                   // seconds the dropper can't set off its own oil, spring, fake or crate

export class Drops {
  constructor(race) {
    this.race = race;
    this.items = new Set();
  }

  add(item) {
    this.items.add(item);
    return item;
  }

  tick(dt) {
    for (const item of this.items) {
      if (item.tick(dt) === false) {
        this.items.delete(item);
        item.remove();
      }
    }
  }

  /** An explosion breaks the crates within its BreakableDist (their OnExplosion). */
  explosion(pos, e) {
    for (const item of this.items) {
      if (!(item instanceof Crate) || item.broken) continue;
      const d = Math.hypot(item.centre[0] - pos[0], item.centre[1] - pos[1], item.centre[2] - pos[2]);
      if (d < (e.BreakableDist ?? 0)) {
        const away = normalize(sub(item.centre, pos));
        item.hit(null, scale(away, (e.BreakableSpeed ?? 0) * MPH));
      }
    }
  }

  /** The crate a missile's path p0-p1 crosses (it breaks), or null. */
  missileHit(p0, p1, velocity) {
    for (const item of this.items) {
      if (item instanceof Crate && !item.broken && item.box.segment(p0, p1)) {
        item.hit(null, velocity);
        return item;
      }
    }
    return null;
  }

  dispose() {
    for (const item of this.items) item.remove();
    this.items.clear();
  }
}

// ---- where things go ------------------------------------------------------------------------------

/** Behind the car on the ground (0x14004eb30): from the middle of the back of its box, 5 m down;
 * the item faces the car's way, stood on the ground's slope. A matrix, or null (no ground). */
function rearDrop(race, racer) {
  const car = racer.physics;
  const box = car.spec.aabb;
  const local = [car.com[0], car.com[1] + box.min[1], car.com[2]];
  const p = toWorld(car, local);
  const hit = race.world.raycast(p[0], p[1], p[2], 0, 0, -1, 5);
  if (!hit) return null;
  const n = hit.normal[2] < 0 ? scale(hit.normal, -1) : hit.normal;
  return frameMatrix(uprightBasis(car.Y, n), [p[0], p[1], p[2] - hit.t]);
}

/** Axes with Z the ground's normal and Y the car's heading along it (0x14024eee0). */
function uprightBasis(forward, up) {
  const X = normalize(cross(forward, up));
  const Y = normalize(cross(up, X));
  return { X, Y, Z: up };
}

function toWorld(car, local) {
  const R = car.R;
  const o = [0, 1, 2].map((i) => car.P[i] - (R[i * 3] * car.com[0] + R[i * 3 + 1] * car.com[1] + R[i * 3 + 2] * car.com[2]));
  return [0, 1, 2].map((i) => o[i] + R[i * 3] * local[0] + R[i * 3 + 1] * local[1] + R[i * 3 + 2] * local[2]);
}

/** A car set off a thing: not while it is a ghost (drives through), not its dropper while immune. */
function canTouch(item, racer, ghostsPass = true) {
  if (racer === item.ignore) return false;
  return !(ghostsPass && racer.effects.passing);
}

/** The touch the car's contact callback (0x140027100) sees of a crate it runs into (no physics
 * contact here): the normal from the crate's middle at the car, the speed they close at along it.
 * This browser's cars only. */
function touchCar(racer, owner, centre) {
  if (racer.remote) return;
  const car = racer.physics;
  const n = normalize(sub(car.P, centre));
  car.contact(owner, n, -dot(car.V, n));
}

// ---- the oil slick ------------------------------------------------------------------------------------

/** VuOilSlickEntity (0x1400752c0, 0x140076180). */
class OilSlick {
  constructor(race, data, dropper) {
    this.race = race;
    this.data = data;
    this.dropper = dropper;
    this.ignore = dropper;
    this.age = 0;
    const car = dropper.physics;
    const hit = race.world.raycast(car.P[0], car.P[1], car.P[2], 0, 0, -1, 5);
    if (!hit) { this.dead = true; return; }
    const ground = [car.P[0], car.P[1], car.P[2] - hit.t];
    const size = [data.Size?.X ?? 0, data.Size?.Y ?? 0];
    this.radius = Math.hypot(size[0] / 2, size[1] / 2) * 0.5;
    this.centre = [ground[0], ground[1], ground[2] + this.radius];
    const frame = basis(car.Y, [0, 0, 1]);
    this.decal = race.props.decal('pfx/textures/Pfx/OilSlick.png', ground, frame, size, data.OffsetZ ?? 0);
    if (!this.decal) this.dead = true;
  }

  tick(dt) {
    if (this.dead) return false;
    this.age += dt;
    if (this.age > IMMUNE) this.ignore = null;
    for (const racer of this.race.racers) {
      if (!canTouch(this, racer) || racer.physics.contacts === 0) continue;
      if (boxDistance(racer.physics, this.centre) <= this.radius) {
        racer.effects.apply(this.data.CarEffect, this.dropper);
        return false;
      }
    }
    return true;
  }

  remove() { this.decal?.remove(); }
}

// ---- the spring ---------------------------------------------------------------------------------------

/** VuSpringObstacleEntity (0x140079b30, 0x14007a950). */
class SpringObstacle {
  constructor(race, data, dropper, matrix) {
    this.race = race;
    this.data = data;
    this.dropper = dropper;
    this.ignore = dropper;
    this.age = 0;
    this.matrix = matrix;
    this.sprung = null;                      // seconds since it went off
    const up = [matrix[8], matrix[9], matrix[10]];
    const at = [matrix[12], matrix[13], matrix[14]];
    const offset = data.CollisionOffset ?? {};
    const base = add(at, add(add(scale([matrix[0], matrix[1], matrix[2]], offset.X ?? 0), scale([matrix[4], matrix[5], matrix[6]], offset.Y ?? 0)), scale(up, offset.Z ?? 0)));
    const half = (data.CollisionCylinderZ?.Height ?? 1) / 2;
    this.axis = [add(base, scale(up, -half)), add(base, scale(up, half))];
    this.radius = data.CollisionCylinderZ?.Radius ?? 1;
    this.model = race.props.place(data.Model, matrix);
    this.model.onLoad = (model) => {
      const clip = model.clips?.find((c) => data.Animation?.endsWith(c.name)) ?? model.clips?.[0];
      if (!clip) return;
      this.mixer = new THREE.AnimationMixer(model.root);
      this.action = this.mixer.clipAction(clip);
      this.action.setLoop(THREE.LoopOnce, 1);
      this.action.clampWhenFinished = true;
      this.action.play();
      this.action.paused = true;                  // frozen on its first frame until it goes off
    };
  }

  tick(dt) {
    this.age += dt;
    if (this.age > IMMUNE) this.ignore = null;
    this.mixer?.update(dt);
    if (this.sprung === null) {
      for (const racer of this.race.racers) {
        if (!canTouch(this, racer) || segmentBoxDistance(this.axis, racer.physics) > this.radius) continue;
        this.race.sounds.play(this.data.SpringSfx, [this.matrix[12], this.matrix[13], this.matrix[14]]);
        racer.effects.apply(this.data.CarEffect, this.dropper);
        this.sprung = 0;
        if (this.action) this.action.paused = false;
        break;
      }
      return true;
    }
    // then gone: opaque for FadeStartTime, fading over FadeDuration
    this.sprung += dt;
    const start = this.data.FadeStartTime ?? 0;
    const f = this.sprung <= start ? 0 : Math.min(1, (this.sprung - start) / (this.data.FadeDuration || 1));
    this.model.opacity(1 - f);
    return f < 1;
  }

  remove() { this.model.remove(); }
}

// ---- the fake crate -----------------------------------------------------------------------------------

/** VuFakePowerUpEntity (0x14006b7d0, 0x14006c310): a crate's look, a crash inside. */
class Fake {
  constructor(race, data, dropper, matrix) {
    this.race = race;
    this.data = data;
    this.dropper = dropper;
    this.ignore = dropper;
    this.age = 0;
    this.matrix = matrix;
    const offset = data.CollisionOffset ?? {};
    this.centre = add([matrix[12], matrix[13], matrix[14]], add(add(scale([matrix[0], matrix[1], matrix[2]], offset.X ?? 0),
      scale([matrix[4], matrix[5], matrix[6]], offset.Y ?? 0)), scale([matrix[8], matrix[9], matrix[10]], offset.Z ?? 0)));
    this.radius = data.CollisionSphere?.Radius ?? 1;
    this.pfx = race.pfx?.start(data.StaticPfx, { matrix: [...matrix] }) ?? null;
  }

  tick(dt) {
    this.age += dt;
    if (this.age > IMMUNE) this.ignore = null;
    for (const racer of this.race.racers) {
      if (!canTouch(this, racer, false) || boxDistance(racer.physics, this.centre) > this.radius) continue;
      if (this.data.BreakPfx) this.race.pfx?.start(this.data.BreakPfx, { matrix: [...this.matrix] });
      if (this.data.BreakSfx) this.race.sounds.play(this.data.BreakSfx, [this.matrix[12], this.matrix[13], this.matrix[14]]);
      racer.effects.apply(this.data.CarEffect, this.dropper);
      return false;
    }
    return true;
  }

  remove() { this.pfx?.stop(false); }
}

// ---- the chicken and mystery crates ------------------------------------------------------------------

/** VuObstacleEntity (0x140072310, 0x140073ed0, 0x140074080). */
class Crate {
  constructor(race, data, dropper, matrix) {
    this.race = race;
    this.data = data;
    this.dropper = dropper;
    this.ignore = dropper;
    this.age = 0;
    this.matrix = matrix;
    this.broken = false;
    const size = data.CollisionBox ?? {};
    const offset = data.CollisionOffset ?? {};
    const X = [matrix[0], matrix[1], matrix[2]]; const Y = [matrix[4], matrix[5], matrix[6]]; const Z = [matrix[8], matrix[9], matrix[10]];
    this.centre = add([matrix[12], matrix[13], matrix[14]], add(add(scale(X, offset.X ?? 0), scale(Y, offset.Y ?? 0)), scale(Z, offset.Z ?? 0)));
    this.box = new OrientedBox(this.centre, [X, Y, Z], [(size.X ?? 1) / 2, (size.Y ?? 1) / 2, (size.Z ?? 1) / 2]);
    this.model = race.props.place(data.Model, matrix);
  }

  tick(dt) {
    this.age += dt;
    if (this.age > IMMUNE) this.ignore = null;
    if (!this.broken) {
      for (const racer of this.race.racers) {
        if (!canTouch(this, racer) || !this.box.touchesCar(racer.physics)) continue;
        touchCar(racer, this, this.centre);
        this.hit(racer, [...racer.physics.V]);
        break;
      }
    }
    return !this.broken;
  }

  /** Broken (0x140073ed0 then 0x140074080): by a car (slowed, shaken, given an effect), or by an
   * explosion or missile (hitVel only). */
  hit(racer, hitVel) {
    if (this.broken) return;
    this.broken = true;
    const race = this.race;
    const prop = race.rules.props?.[this.data.PropType] ?? {};
    if (racer) {
      const car = racer.physics;
      // the car's Durability, and an AI's Performance Toughness (its personality's; 1 for the player)
      const durability = car.spec.stats.durability ?? 1;
      const toughness = racer.player ? 1 : (race.rules.ai?.personality?.Performance?.Toughness ?? 1);
      const k = racer.effects.counts.smash === 0 ? 1 / (toughness * durability) : 0;
      const keep = 1 - k * (prop['Speed Penalty'] ?? 0);
      car.kick((V) => { for (let i = 0; i < 3; i++) V[i] *= keep; });
      const shake = prop['Camera Shake'];
      if (racer.player && shake && racer.effects.counts.smash === 0) {
        race.chase?.shake({ magnitude: shake.Magnitude ?? 0, frequency: shake.Frequency ?? 0, falloff: shake['Falloff Time'] ?? 0,
          priority: 0, time: (shake['Falloff Time'] ?? 0) + (shake.Duration ?? 0) }, true);
      }
    }
    race.props.breakApart(this.data.BreakableModel, this.matrix, hitVel, this.data);
    if (this.data.BreakPfx) race.pfx?.start(this.data.BreakPfx, { matrix: [...this.matrix] });
    if (this.data.BreakSfx) race.sounds.play(this.data.BreakSfx, [...this.centre]);
    const effects = this.data.CarEffects ?? [];
    if (racer && effects.length) racer.effects.apply(effects[Math.floor(Math.random() * effects.length)], this.dropper);
  }

  remove() { this.model.remove(); }
}

// ---- the beach balls ----------------------------------------------------------------------------------

/** VuSpringBallEntity (0x1400784b0, 0x140079510): a real ball. */
class Ball {
  constructor(race, data, dropper, yaw, speed) {
    this.race = race;
    this.data = data;
    this.dropper = dropper;
    this.ignore = dropper;
    this.age = 0;
    const car = dropper.physics;
    const pos = [...car.P];
    const c = Math.cos(yaw); const s = Math.sin(yaw);
    const Y = add(scale(car.X, -s), scale(car.Y, c));
    const vel = add(scale(Y, speed), car.V);
    const { Ammo } = race.world;
    const radius = data.Radius ?? 0.75;
    const mass = data.Mass ?? 10;
    this.radius = radius;
    this.shape = new Ammo.btSphereShape(radius);
    const inertia = new Ammo.btVector3(0, 0, 0);
    this.shape.calculateLocalInertia(mass, inertia);
    this.body = race.world.addBody(mass, this.shape, inertia, 'loose');
    Ammo.destroy(inertia);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(race.world.vector(0, ...pos));
    const q = randomQuaternion();
    const rotation = new Ammo.btQuaternion(...q);
    t.setRotation(rotation);
    this.body.setCenterOfMassTransform(t);
    this.body.getMotionState().setWorldTransform(t);
    Ammo.destroy(rotation);
    Ammo.destroy(t);
    this.body.setDamping(data.LinearDamping ?? 0, 0);
    this.body.setLinearVelocity(race.world.vector(0, ...vel));
    this.body.activate();
    this.pos = pos;
    this.model = race.props.place(data.Model, frameMatrix({ X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, pos));
    if (data.StartSfx) race.sounds.play(data.StartSfx, pos);
  }

  tick(dt) {
    this.age += dt;
    if (this.age > (this.data.SelfCollisionTime ?? 0)) this.ignore = null;
    const t = this.body.getWorldTransform();
    const o = t.getOrigin(); const r = t.getRotation();
    this.pos = [o.x(), o.y(), o.z()];
    const q = [r.x(), r.y(), r.z(), r.w()];
    this.model.object.matrix.fromArray(sceneMatrix(q, this.pos));
    this.model.object.matrixWorldNeedsUpdate = true;
    for (const racer of this.race.racers) {
      if (!canTouch(this, racer) || boxDistance(racer.physics, this.pos) > this.radius) continue;
      if (this.data.SpringSfx) this.race.sounds.play(this.data.SpringSfx, this.pos);
      racer.effects.apply(this.data.CarEffect, this.dropper);
      return false;
    }
    return this.age <= (this.data.LifeTime ?? 0);
  }

  remove() {
    this.model.remove();
    this.race.world.removeBody(this.body);
  }
}

// ---- the plants ---------------------------------------------------------------------------------------

/** VuPlantEntity (0x140076cc0, 0x1400777a0). */
class Plant {
  constructor(race, db, planter, matrix) {
    this.race = race;
    this.db = db;
    this.planter = planter;
    this.age = 0;
    const R = db.Radius ?? 1;
    this.radius = R;
    this.centre = add([matrix[12], matrix[13], matrix[14]], scale([matrix[8], matrix[9], matrix[10]], R));
    this.pfx = db.ItemPfx ? race.pfx?.start(db.ItemPfx, { matrix: [...matrix] }) ?? null : null;
    this.fading = false;
  }

  tick(dt) {
    for (const racer of this.race.racers) {
      if (racer === this.planter || racer.effects.passing) continue;
      if (boxDistance(racer.physics, this.centre) <= this.radius) racer.effects.apply(this.db.CarEffect, this.planter);
    }
    this.age += dt;
    const life = this.db.LifeTime ?? 0;
    if (!this.fading && this.age > life - (this.db.FadeTime ?? 0)) {
      this.fading = true;
      this.pfx?.stop(true);
    }
    return this.age <= life;
  }

  remove() { this.pfx?.stop(false); }
}

// ---- the effects that drop them --------------------------------------------------------------------------

/** VuCarDropOilSlickEffect (0x14004f250). */
class DropOilSlick extends CarEffect {
  onApply(db) {
    const slick = new OilSlick(this.race, db.OilSlickData ?? {}, this.racer);
    if (!slick.dead) this.race.drops.add(slick);
  }
}

/** VuCarDropSpringEffect (0x14004f0e0). */
class DropSpring extends CarEffect {
  onApply(db) {
    const m = rearDrop(this.race, this.racer);
    if (m) this.race.drops.add(new SpringObstacle(this.race, db.SpringData ?? {}, this.racer, m));
  }
}

/** VuCarDropFakeEffect (0x14004ef70). */
class DropFake extends CarEffect {
  onApply(db) {
    const m = rearDrop(this.race, this.racer);
    if (m) this.race.drops.add(new Fake(this.race, db.FakeData ?? {}, this.racer, m));
  }
}

/** VuCarDropBreakableEffect (0x14004ee00): the chicken and mystery crates. */
class DropBreakable extends CarEffect {
  onApply(db) {
    const m = rearDrop(this.race, this.racer);
    if (m) this.race.drops.add(new Crate(this.race, db.BreakableData ?? {}, this.racer, m));
  }
}

/** One a frame at most, so that `count` are spread evenly over what is left of the effect
 * (0x140046e90, 0x14004a550): true when one is due now. */
function due(effect, stream, dt) {
  const n = Math.max(0, Math.floor((effect.remaining - dt) * stream.rate));
  if (n < stream.left) {
    stream.left--;
    return true;
  }
  return false;
}

/** VuCarDropBallsEffect (0x1400469b0, 0x140046e90): BeachBro's beach balls. */
class DropBalls extends CarEffect {
  onApply(db) {
    const stack = this.reapply === 'Stack';
    const length = this.remaining || 1;
    this.drops = { left: (stack ? this.drops?.left ?? 0 : 0) + (db.DropCount ?? 0), rate: 0 };
    this.shots = { left: (stack ? this.shots?.left ?? 0 : 0) + (db.ShootCount ?? 0), rate: 0 };
    this.drops.rate = (db.DropCount ?? 0) / length;
    this.shots.rate = (db.ShootCount ?? 0) / length;
  }

  onTick(dt) {
    const db = this.db;
    const spread = (s) => (Math.random() - 0.5) * s * DEG;
    if (due(this, this.drops, dt)) this.#ball(Math.PI + spread(db.DropSpread ?? 0), (db.DropSpeed ?? 0) * MPH);
    if (due(this, this.shots, dt)) this.#ball(spread(db.ShootSpread ?? 0), (db.ShootSpeed ?? 0) * MPH);
  }

  #ball(yaw, speed) {
    this.race.drops.add(new Ball(this.race, this.db.BallData ?? {}, this.racer, yaw, speed));
  }
}

/** VuCarPlantEffect (0x14004a020, 0x14004a040, 0x14004a550, 0x14004a510): Hula's flowers, Rad's fire. */
class PlantEffect extends CarEffect {
  onStart() {
    this.car.boost.count++;
    this.controller.counts.traction++;
    this.last = [0, 0, 0];
  }

  onApply(db) {
    this.car.boost.maxSpeed = this.car.spec.engine.maxSpeed + (db.Speed ?? 0);
    this.car.boost.power = db.Power ?? 0;
    this.car.tractionScale = db.TractionFactor ?? 0;
    this.plants = { left: db.MaxCount ?? 0, rate: (db.MaxCount ?? 0) / (this.remaining || 1) };
  }

  onTick(dt) {
    if (!due(this, this.plants, dt)) return;
    const db = this.db;
    const car = this.car;
    const hit = this.race.world.raycast(car.P[0], car.P[1], car.P[2], 0, 0, -1, db.MaxHeight ?? 0);
    if (!hit) return;
    const p = [car.P[0], car.P[1], car.P[2] - hit.t];
    if (Math.hypot(p[0] - this.last[0], p[1] - this.last[1], p[2] - this.last[2]) <= 2 * (db.Radius ?? 1)) return;
    const n = hit.normal[2] < 0 ? scale(hit.normal, -1) : hit.normal;
    this.race.drops.add(new Plant(this.race, db, this.racer, frameMatrix(uprightBasis(car.Y, n), p)));
    this.last = p;
  }

  onStop() {
    this.car.boost.count--;
    if (--this.controller.counts.traction === 0) this.car.tractionScale = 1;
  }
}

register({
  VuCarDropOilSlickEffect: DropOilSlick,
  VuCarDropSpringEffect: DropSpring,
  VuCarDropFakeEffect: DropFake,
  VuCarDropBreakableEffect: DropBreakable,
  VuCarDropBallsEffect: DropBalls,
  VuCarPlantEffect: PlantEffect,
});

// ---- shapes -------------------------------------------------------------------------------------------

/** A box: centre, axes (unit), half sizes. */
class OrientedBox {
  constructor(centre, axes, half) {
    Object.assign(this, { centre, axes, half });
  }

  /** Whether it overlaps a car's box (the separating axis test: 15 axes). */
  touchesCar(car) {
    const A = this.axes;
    const B = [car.X, car.Y, car.Z];
    const a = this.half; const b = car.halfExtents;
    const t = sub(car.P, this.centre);
    const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => dot(A[i], B[j])));
    const AR = R.map((row) => row.map((v) => Math.abs(v) + 1e-6));
    const tA = [dot(t, A[0]), dot(t, A[1]), dot(t, A[2])];
    for (let i = 0; i < 3; i++) if (Math.abs(tA[i]) > a[i] + b[0] * AR[i][0] + b[1] * AR[i][1] + b[2] * AR[i][2]) return false;
    for (let j = 0; j < 3; j++) {
      if (Math.abs(tA[0] * R[0][j] + tA[1] * R[1][j] + tA[2] * R[2][j]) > a[0] * AR[0][j] + a[1] * AR[1][j] + a[2] * AR[2][j] + b[j]) return false;
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const i1 = (i + 1) % 3; const i2 = (i + 2) % 3; const j1 = (j + 1) % 3; const j2 = (j + 2) % 3;
        const ra = a[i1] * AR[i2][j] + a[i2] * AR[i1][j];
        const rb = b[j1] * AR[i][j2] + b[j2] * AR[i][j1];
        if (Math.abs(tA[i2] * R[i1][j] - tA[i1] * R[i2][j]) > ra + rb) return false;
      }
    }
    return true;
  }

  /** Whether the segment p0-p1 crosses it. */
  segment(p0, p1) {
    const a = sub(p0, this.centre); const b = sub(p1, this.centre);
    const la = this.axes.map((ax) => dot(a, ax)); const lb = this.axes.map((ax) => dot(b, ax));
    const c = [0, 1, 2].map((i) => (la[i] + lb[i]) / 2); const w = [0, 1, 2].map((i) => (lb[i] - la[i]) / 2);
    const aw = w.map(Math.abs); const e = this.half;
    for (let i = 0; i < 3; i++) if (Math.abs(c[i]) > e[i] + aw[i]) return false;
    if (Math.abs(c[1] * w[2] - c[2] * w[1]) > e[1] * aw[2] + e[2] * aw[1]) return false;
    if (Math.abs(c[2] * w[0] - c[0] * w[2]) > e[0] * aw[2] + e[2] * aw[0]) return false;
    if (Math.abs(c[0] * w[1] - c[1] * w[0]) > e[0] * aw[1] + e[1] * aw[0]) return false;
    return true;
  }
}

/** How far a point is from a car's box (0 inside). */
function boxDistance(car, p) {
  const d = sub(p, car.P);
  const axes = [car.X, car.Y, car.Z];
  let out = 0;
  for (let i = 0; i < 3; i++) {
    const over = Math.abs(dot(d, axes[i])) - car.halfExtents[i];
    if (over > 0) out += over * over;
  }
  return Math.sqrt(out);
}

/** The least distance between a segment and a car's box (ternary search along the segment: the
 * distance to a box is convex along a line). */
function segmentBoxDistance([p0, p1], car) {
  let lo = 0; let hi = 1;
  const at = (t) => boxDistance(car, add(p0, scale(sub(p1, p0), t)));
  for (let k = 0; k < 24; k++) {
    const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3;
    if (at(m1) < at(m2)) hi = m2; else lo = m1;
  }
  return at((lo + hi) / 2);
}

function frameMatrix(f, p) {
  return [f.X[0], f.X[1], f.X[2], 0, f.Y[0], f.Y[1], f.Y[2], 0, f.Z[0], f.Z[1], f.Z[2], 0, p[0], p[1], p[2], 1];
}

/** A rotation and position in the game's axes as a scene matrix's elements. */
function sceneMatrix(q, p) {
  const [x, y, z, w] = q;
  const m = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    p[0], p[1], p[2], 1,
  ];
  const s = [-1, 1, 1]; const map = [0, 2, 1];
  const out = new Array(16).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 4 + r] = s[r] * s[c] * m[map[c] * 4 + map[r]];
  out[12] = -p[0]; out[13] = p[2]; out[14] = p[1]; out[15] = 1;
  return out;
}

/** Random Euler angles, each in [-pi, pi) (0x140244ae0), as a quaternion. */
function randomQuaternion() {
  const [x, y, z] = [0, 1, 2].map(() => (Math.random() * 2 - 1) * Math.PI);
  const cx = Math.cos(x / 2); const sx = Math.sin(x / 2);
  const cy = Math.cos(y / 2); const sy = Math.sin(y / 2);
  const cz = Math.cos(z / 2); const sz = Math.sin(z / 2);
  // Rz Ry Rx
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}
