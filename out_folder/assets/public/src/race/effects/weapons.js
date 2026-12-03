// The power-ups that fire something, as the game's shooting effects fire (exe; C_projectiles
// spec): the effect only launches; what it launches flies on its own (../projectiles.js).
// - A missile (homing missile, tornado, remote control, fireball, freeze ray, firework): with a
//   TargetAcquisitionCone, a homing missile at the nearest car in the cone within Range, or a
//   straight one when there is none; without, a straight one.
// - Bunny's carrots: MaxCount straight missiles spread over the effect's Duration, one a frame at
//   most, each from where the car is then.
// - The scatter shot: three, 5 degrees apart, bouncing off walls.
// - The hydra: MissileCount heads fanned out (a random yaw and a nose-up pitch each), each at a
//   car in its cone or at nothing, picked at random.
// - The Death Bat, the Earth Strike, lightning, the disco ball and the tiki curse: one each.
// Online the car a shot goes for and a hydra's random fan are the shooter's browser's (pick,
// random: effects/car-effects.js), so the same shots fly in every browser.
import { register } from './car-effects.js';
import { CarEffect } from './effect.js';
import { BestLine, DeathBat, EarthStrike, Lightning, Missile, findTarget, shootFrame, turned } from '../projectiles.js';

const DEG = Math.PI / 180;

/** VuCarShootMissileBaseEffect's shot (0x14004f360). */
function shoot(effect, data, frame = shootFrame(effect.racer)) {
  const { race, racer } = effect;
  const cone = data.TargetAcquisitionCone ?? 0;
  const target = cone > 0 ? effect.controller.pick(() => findTarget(race, racer, data.Range ?? 0, Math.cos((cone / 2) * DEG))) : null;
  race.projectiles.add(new Missile(race, data, racer, frame, target));
}

/** VuCarShootMissileEffect. */
class ShootMissile extends CarEffect {
  onApply(db) { shoot(this, db.MissileData ?? {}); }
}

/** VuCarShootMissilesEffect: Bunny's carrots. */
class ShootMissiles extends CarEffect {
  onApply(db) {
    const n = db.MaxCount ?? 0;
    this.count = this.reapply === 'Stack' ? (this.count ?? 0) + n : n;
    this.rate = this.remaining > 0 ? this.count / this.remaining : 0;
  }

  onTick(dt) {
    const due = Math.max(0, Math.floor((this.remaining - dt) * this.rate));
    if (this.count > due) {
      this.count--;
      shoot(this, this.db.MissileData ?? {});
    }
  }
}

/** VuCarScatterShotEffect (0x14004ff00). */
class ScatterShot extends CarEffect {
  onApply(db) {
    const base = shootFrame(this.racer);
    for (const data of db.MissileData ?? []) {
      this.race.projectiles.add(new Missile(this.race, data, this.racer, turned(base, (data.AngularOffset ?? 0) * DEG)));
    }
  }
}

/** VuCarShootHydraEffect (0x1400502e0). */
class ShootHydra extends CarEffect {
  onApply(db) {
    const data = db.MissileData ?? {};
    const car = this.car;
    const range = data.Range ?? 0;
    const cosHalf = Math.cos(((data.TargetAcquisitionCone ?? 0) / 2) * DEG);
    const candidates = this.race.racers.filter((c) => {
      if (c === this.racer) return false;
      const d = [c.physics.P[0] - car.P[0], c.physics.P[1] - car.P[1], c.physics.P[2] - car.P[2]];
      const L = Math.hypot(...d);
      const Y = car.Y;
      return L < range && L > 1e-6 && (d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2]) / L > cosHalf;
    });
    candidates.push(null);                        // "no target" is always one of the picks
    const base = shootFrame(this.racer);
    const [y0, y1] = db.YawRange ?? [0, 0];
    const [p0, p1] = db.PitchRange ?? [0, 0];
    const c = this.controller;
    for (let i = 0; i < (db.MissileCount ?? 0); i++) {
      const target = c.pick(() => candidates[Math.floor(Math.random() * candidates.length)]);
      const yaw = (y0 + c.random() * (y1 - y0)) * DEG;
      const pitch = (p0 + c.random() * (p1 - p0)) * DEG;
      this.race.projectiles.add(new Missile(this.race, data, this.racer, turned(base, yaw, pitch), target));
    }
  }
}

/** VuCarShootFirstMissileEffect: the Death Bat. */
class ShootFirstMissile extends CarEffect {
  onApply(db) { this.race.projectiles.add(new DeathBat(this.race, db.MissileData ?? {}, this.racer)); }
}

/** VuCarShootEarthStrikeEffect. */
class ShootEarthStrike extends CarEffect {
  onApply(db) { this.race.projectiles.add(new EarthStrike(this.race, db.MissileData ?? {}, this.racer)); }
}

/** VuCarShootLightningEffect. */
class ShootLightning extends CarEffect {
  onApply(db) { this.race.projectiles.add(new Lightning(this.race, db.LightningData ?? {}, this.racer)); }
}

/** VuCarShootBestLineMissileEffect: the disco ball, the tiki curse. */
class ShootBestLine extends CarEffect {
  onApply(db) { this.race.projectiles.add(new BestLine(this.race, db.MissileData ?? {}, this.racer)); }
}

register({
  VuCarShootMissileEffect: ShootMissile,
  VuCarShootMissilesEffect: ShootMissiles,
  VuCarScatterShotEffect: ScatterShot,
  VuCarShootHydraEffect: ShootHydra,
  VuCarShootFirstMissileEffect: ShootFirstMissile,
  VuCarShootEarthStrikeEffect: ShootEarthStrike,
  VuCarShootLightningEffect: ShootLightning,
  VuCarShootBestLineMissileEffect: ShootBestLine,
});
