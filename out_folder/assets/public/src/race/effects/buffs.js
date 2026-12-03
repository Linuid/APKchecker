// The effects a car gives itself, and the ones that go out to the others, as the game's effect
// classes do them (exe: the classes' virtual functions; A_framework_buffs spec):
// - Boost: top speed + 30 mph and a fifth more drive for 3 s (each more boost adds 3 s); on the
//   ground it jumps half-way to its new top speed at once.
// - Start boost: Power-Up pressed in the moment before "Go!", throttle down: a kick forward of
//   80% of top speed and up at 20 degrees.
// - Spiked tyres: twice the grip, wider tyres, 10 s.
// - Shield: 5 s of blocking the power-ups that can be blocked, and whatever such effects the car
//   has is shaken off.
// - Toughness: 5 s of wrecking any car it touches (and breakable props).
// - Skeleton's ghost: 8 s see-through and cyan, driving through the other cars and dropped things,
//   shielded; can't be hit.
// - Lucha, Roller, the police chase: twice the drive and grip, + 40 (30) mph, shielded; Lucha's
//   and Roller's touch wrestles or wrecks; the police car flashes its sirens.
// - The globals (ball and chain, big tyres, confusion, earthquake, low gravity, nitro): the
//   effect goes to every car ahead of the one that used it, or less than 25 m behind.
// - Alien's swap: the nearest car in view within 120 m is locked on for 2 s, then the two swap
//   places; if it leaves the view the lock fails. (Online the swapper's browser decides it all;
//   the other car's browser moves that car.)
// - Low gravity: a third of the gravity and a hop of 20 mph, 5 s.
// - Big tyres: tyres twice the size on springs twice as stiff without damping, 5 s.
// - Nitro: 5 s in which touching a wall or car side-on makes the car blow up.
import * as THREE from 'three';
import { register } from './car-effects.js';
import { CarEffect } from './effect.js';
import { carMatrix, position } from '../space.js';
import { gameToScene } from '../../garage-models.js';

const MPH = 0.44704;
const DEG = Math.PI / 180;

/** VuCarBoostEffect. */
class Boost extends CarEffect {
  onStart() { this.car.boost.count++; }

  onApply(db) {
    const e = this.car.spec.engine;
    this.car.boost.maxSpeed = e.maxSpeed + (db.Speed ?? 0);
    this.car.boost.power = db.Power ?? 0;
    if (this.racer.state.finished === null && this.car.contacts > 0) {
      // half the way to the boosted top speed at once, forward along the ground
      const target = (e.maxSpeed + (db.Speed ?? 0)) * MPH;
      const n = this.car.normal;
      const X = this.car.X;
      const d = [n[1] * X[2] - n[2] * X[1], n[2] * X[0] - n[0] * X[2], n[0] * X[1] - n[1] * X[0]];
      const length = Math.hypot(...d) || 1;
      this.car.kick((V) => {
        const vf = V[0] * d[0] + V[1] * d[1] + V[2] * d[2];
        if (vf >= target) return;
        const k = ((target - vf) * (db.InstantRatio ?? 0)) / length;
        for (let i = 0; i < 3; i++) V[i] += d[i] * k;
      });
    }
  }

  onTick() {
    if (this.racer.state.finished !== null || this.car.crashed) this.remaining = 0;
  }

  onStop() { this.car.boost.count--; }
}

/** VuCarBoostStartEffect: a kick forward and up. */
class BoostStart extends CarEffect {
  onApply(db) {
    const s = this.car.spec.engine.maxSpeed * MPH * (db.Amount ?? 0);
    const up = Math.tan((db.Angle ?? 0) * DEG) * s;
    const Y = this.car.Y; const Z = this.car.Z;
    this.car.kick((V) => { for (let i = 0; i < 3; i++) V[i] += Y[i] * s + Z[i] * up; });
  }
}

/** The tyres' grip factor: the last effect sets it, back to 1 once none holds it. */
function startTraction(effect) { effect.controller.counts.traction++; }

function stopTraction(effect) {
  if (--effect.controller.counts.traction === 0) effect.car.tractionScale = 1;
}

/** VuCarChangeTractionEffect: spiked tyres. */
class ChangeTraction extends CarEffect {
  onStart() { startTraction(this); }

  onApply(db) {
    this.car.tractionScale = db.TractionFactor ?? 0;
    this.racer.wheelWidth = db.WheelScaleX ?? 1;
  }

  onStop() {
    stopTraction(this);
    this.racer.wheelWidth = 1;
  }
}

/** VuCarShieldEffect: blocks; shakes off the effects in RemoveEffects; ends a camera shake. */
function startShield(effect, db) {
  const c = effect.controller;
  c.counts.shield++;
  const remove = new Set(db.RemoveEffects ?? []);
  for (const [type, other] of c.active) if (remove.has(type)) other.remaining = 0;
  if (effect.racer.player) effect.race.chase?.shake(null);
}

class Shield extends CarEffect {
  onStart(db) { startShield(this, db); }

  onStop() { this.controller.counts.shield--; }
}

/** VuCarToughnessEffect: any car it touches gets SmashCarEffect. */
class Toughness extends CarEffect {
  onStart(db) {
    this.controller.counts.smash++;
    this.controller.smashEffect = db.SmashCarEffect ?? '';
  }

  onStop() { this.controller.counts.smash--; }
}

/** VuCarGhostEffect: the Skeleton's ghost. */
class Ghost extends CarEffect {
  onStart(db) {
    startShield(this, db);
    this.controller.counts.ghost++;
    this.controller.ghostRef++;
    this.controller.updateGhost();
    const c = db.OverrideColor;
    this.racer.setLook?.({ opacity: db.CarAlpha ?? 1, tint: c ? [(c.R ?? 0) / 255, (c.G ?? 0) / 255, (c.B ?? 0) / 255] : null });
  }

  onStop() {
    this.racer.setLook?.({ opacity: 1, tint: null });
    this.controller.counts.ghost--;
    this.controller.ghostRef--;
    this.controller.updateGhost();
    this.controller.counts.shield--;
  }
}

/** VuCarSuperEffect: Lucha, Roller, the police chase. */
class Super extends CarEffect {
  onStart(db) {
    const c = this.controller;
    c.counts.smash++;
    c.smashEffect = db.SmashCarEffect ?? '';
    this.car.boost.count++;
    c.counts.shield++;
    startTraction(this);
    this.sirens = db.Sirens?.length ? new Sirens(this.racer, db.Sirens) : null;
  }

  onApply(db) {
    this.car.boost.power = db.Power ?? 0;
    this.car.boost.maxSpeed = this.car.spec.engine.maxSpeed + (db.Speed ?? 0);
    this.car.tractionScale = db.TractionFactor ?? 0;
  }

  onTick(dt) { this.sirens?.update(dt, this.race.camera); }

  onStop() {
    const c = this.controller;
    c.counts.smash--;
    this.car.boost.count--;
    c.counts.shield--;
    stopTraction(this);
    this.sirens?.remove();
  }
}

/** The police car's flashing lights (Sirens): a glow each (Pfx/Corona_cartoon, 3 m) on the car's
 * PoliceChase mount point, its brightness following its Pattern (time, value) round a loop, faded
 * out between 100 and 150 m away. */
class Sirens {
  constructor(racer, sirens) {
    this.racer = racer;
    const mount = racer.physics.spec.mounts?.PoliceChase ?? { position: [0, 0, 0], scale: 1 };
    this.time = 0;
    this.lights = sirens.map((s) => {
      const material = new THREE.SpriteMaterial({
        map: sirenTexture(), color: new THREE.Color((s.TextureColor?.R ?? 255) / 255, (s.TextureColor?.G ?? 255) / 255, (s.TextureColor?.B ?? 255) / 255),
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
      });
      const sprite = new THREE.Sprite(material);
      const p = mount.position; const r = s.RelPos ?? {};
      gameToScene([p[0] + (r.X ?? 0) * mount.scale, p[1] + (r.Y ?? 0) * mount.scale, p[2] + (r.Z ?? 0) * mount.scale], sprite.position);
      sprite.scale.setScalar((s.TextureSize ?? 3) * 2);
      racer.carRoot.add(sprite);
      return { sprite, pattern: s.Pattern ?? [[0, 1]], drawDist: s.DrawDist ?? 150, fadeDist: s.FadeDist ?? 50 };
    });
  }

  update(dt, camera) {
    this.time += dt;
    for (const light of this.lights) {
      const pattern = light.pattern;
      const loop = pattern[pattern.length - 1][0] || 1;
      const t = this.time % loop;
      let value = pattern[0][1];
      for (let i = 1; i < pattern.length; i++) {
        if (t <= pattern[i][0]) {
          const [t0, v0] = pattern[i - 1]; const [t1, v1] = pattern[i];
          value = t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v1;
          break;
        }
      }
      const distance = light.sprite.getWorldPosition(TMP_V).distanceTo(camera.position);
      const fade = Math.max(0, Math.min(1, (light.drawDist - distance) / light.fadeDist));
      light.sprite.material.opacity = value * fade;
    }
  }

  remove() {
    for (const light of this.lights) {
      light.sprite.removeFromParent();
      light.sprite.material.dispose();
    }
  }
}

let corona = null;
function sirenTexture() {
  if (!corona) {
    corona = new THREE.TextureLoader().load('assets/pfx/textures/Pfx/Corona_cartoon.png');
    corona.colorSpace = THREE.NoColorSpace;
  }
  return corona;
}

/** VuCarStartGlobalEffect: CarEffect on every car further round than StartDistance behind. */
class StartGlobal extends CarEffect {
  onStart(db) {
    const self = this.racer;
    for (const other of this.race.racers) {
      if (other === self) continue;
      if ((db.StartDistance ?? 0) < other.state.s - self.state.s) other.effects.apply(db.CarEffect, self);
    }
  }
}

/** VuCarTranslocateEffect: the Alien's swap. */
class Translocate extends CarEffect {
  onStart(db) {
    this.range = db.Range ?? 0;
    this.target = this.controller.pick(() => this.#find());
    if (this.target) {
      const target = this.target;
      if (db.StartSfx) this.targetSfx = this.race.sounds.play(db.StartSfx, () => position(carMatrix(target.physics, 1, TMP_M)));
      if (db.LoopingPfx?.Name) this.targetPfx = this.race.pfx?.start(db.LoopingPfx.Name, { follow: () => carMatrix(target.physics, target.alpha ?? 1, this.pfxMatrix ??= new Array(16)) });
    }
  }

  /** The nearest other car within Range of this car's camera, in its view and not behind the
   * track's scenery, no more than half a lap away (0x14004d160). */
  #find() {
    const eye = this.race.eyeOf(this.racer);
    const half = this.race.track.line.length / 2;
    let best = this.range;
    let target = null;
    for (const other of this.race.racers) {
      if (other === this.racer || other.gone || Math.abs(this.racer.state.s - other.state.s) >= half) continue;
      const p = this.race.centreOf(other);
      const d = Math.hypot(p[0] - eye.position[0], p[1] - eye.position[1], p[2] - eye.position[2]);
      if (d >= best || !eye.sees(p)) continue;
      const dir = [(p[0] - eye.position[0]) / d, (p[1] - eye.position[1]) / d, (p[2] - eye.position[2]) / d];
      if (this.race.world.raycast(...eye.position, ...dir, d)) continue;
      target = other;
      best = d;
    }
    return target;
  }

  onTick() {
    if (this.racer.remote) return;            // online: its own browser says how the lock ends
    const t = this.target;
    if (t) {
      const lost = this.racer.state.finished !== null || t.state.finished !== null || this.car.crashed || t.physics.crashed
        || !this.race.eyeOf(this.racer).sees(this.race.centreOf(t));
      if (lost) {
        if (this.db.FailSfx) this.race.sounds.play(this.db.FailSfx, position(carMatrix(t.physics, 1, TMP_M)));
        this.target = null;
      }
    }
    if (!this.target) this.remaining = 0;
  }

  /** Online: whether the swap happened, for the other browsers (they end the lock with it). */
  netEnd() { return { swapped: !!this.target }; }

  onNetEnd(m) {
    if (!m.swapped) this.target = null;
  }

  onStop() {
    this.targetSfx?.stop();
    this.targetPfx?.stop(true);
    const db = this.db;
    if (!this.target) {
      if (db.FailSfx) this.race.sounds.play(db.FailSfx, position(carMatrix(this.car, 1, TMP_M)));
      return;
    }
    if (!this.racer.remote) this.race.swap(this.racer, this.target);
    for (const r of [this.racer, this.target]) {
      if (db.SuccessSfx) this.race.sounds.play(db.SuccessSfx, position(carMatrix(r.physics, 1, TMP_M)));
      if (db.SuccessPfx?.Name) this.race.pfx?.start(db.SuccessPfx.Name, { matrix: carMatrix(r.physics, 1, new Array(16)) });
    }
  }
}

/** VuLowGravityEffect. */
class LowGravity extends CarEffect {
  onStart() { this.controller.counts.lowGravity++; }

  onApply(db) {
    this.car.setGravityFactor(db.GravityFactor ?? 0);
    const v = (db.VerticalSpeed ?? 0) * MPH;
    this.car.kick((V) => { V[2] += v; });
  }

  onStop() {
    this.car.setGravityFactor(1);
    this.controller.counts.lowGravity--;
  }
}

/** VuCarChangeTiresEffect: big tyres, bouncing (BounceSfx on landing, at most every
 * BounceSfxThreshold seconds). */
class ChangeTires extends CarEffect {
  onApply(db) {
    this.car.wheelScale = db.WheelScale ?? 0;
    this.car.springFactor = db.SpringFactor ?? 0;
    this.car.dampingFactor = db.DampingFactor ?? 0;
    this.bounce = db.BounceSfx;
    this.interval = db.BounceSfxThreshold ?? 0;
    this.wait = 0;
  }

  onTick(dt) {
    this.wait -= dt;
    if (this.bounce && this.car.landed && this.wait <= 0) {
      this.race.sounds.play(this.bounce, position(carMatrix(this.car, 1, TMP_M)));
      this.wait = this.interval;
    }
  }

  onStop() {
    this.car.wheelScale = 1;
    this.car.springFactor = 1;
    this.car.dampingFactor = 1;
  }
}

/** VuCarNitroEffect: a side-on touch crashes the car; crashed, it explodes as the effect ends. */
class Nitro extends CarEffect {
  onStart() { this.controller.counts.nitro++; }

  onTick() {
    if (this.car.crashed) {
      this.exploded = true;
      this.remaining = 0;
    }
  }

  onStop() {
    this.controller.counts.nitro--;
    if (this.exploded) {
      this.loopPfx?.stop(false);
      this.loopPfx = null;
      this.race.explode(this.db.Explosion, position(carMatrix(this.car, 1, TMP_M)), this.racer);
    }
  }
}

const TMP_M = new Array(16);
const TMP_V = new THREE.Vector3();

register({
  VuCarBoostEffect: Boost,
  VuCarBoostStartEffect: BoostStart,
  VuCarChangeTractionEffect: ChangeTraction,
  VuCarShieldEffect: Shield,
  VuCarToughnessEffect: Toughness,
  VuCarGhostEffect: Ghost,
  VuCarSuperEffect: Super,
  VuCarStartGlobalEffect: StartGlobal,
  VuCarTranslocateEffect: Translocate,
  VuLowGravityEffect: LowGravity,
  VuCarChangeTiresEffect: ChangeTires,
  VuCarNitroEffect: Nitro,
});

