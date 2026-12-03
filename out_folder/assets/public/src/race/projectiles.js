// What the power-ups fire, flying as the game's missile entities fly them (exe; C_projectiles
// spec). Everything is in the game's axes (X right, Y forward, Z up).
// - Every shot starts at the middle of the shooter's box, pointing where the car points (along
//   the ground when a wheel touches it).
// - A missile (VuDumbMissileEntity, VuHomingMissileEntity) moves once a physics step at a constant
//   speed. Gravity bends its path down until the ground is within its Altitute below: so it flies
//   level at the height it was fired from, climbs slopes and dives over drops. A wall or prop in
//   its way ends it (a scatter shot bounces off walls). A homing one aims straight at its target's
//   centre of mass, easing in from where it was fired over PreHomingRange metres; it drops a target
//   that turns ghost and looks for another in its cone. Once a frame the path it flew is tested
//   against each car's box grown by CarCollisionRadius: a car it crosses is hit (its effect), the
//   missile blowing up at its middle. It never hits its own car. Past its Range it blows up.
// - The Death Bat (VuFirstMissileEntity) follows the racing line 2 m up through walls and all,
//   wiping out whoever it passes, until the leader is within 100 m ahead in plain sight: then it
//   flies at the leader until it hits.
// - The Earth Strike runs along the ground, cracking it (a fading track), launching every car it
//   passes within 3 m, and ends at a wall or after 100 m.
// - Lightning strikes the nearest car within its cone and range at once; the bolt is drawn for a
//   second, jagged anew every frame.
// - The disco ball and the tiki curse follow the racing line 4 m up for 5 s (and 2 s fading),
//   catching every car within 20 m once.
// - An explosion (ExplosionDB) throws the bodies near it (a speed that depends on their mass, at
//   least 45 degrees upwards, less further out), shakes the camera and, close in, applies its
//   CarEffect (to its own car too when CarEffectSelf).
// Online every browser flies every shot; each says what hit its own cars. A missile that hit one
// of them blows up at that car in the other browsers too (its 'boom'; shots are numbered by their
// shooter, the same everywhere).
import * as THREE from 'three';
import { gameToScene } from '../garage-models.js';

const MPH = 0.44704;
const G = 9.806;                    // the missiles' Gravity is in g
const DEG = Math.PI / 180;

export class Projectiles {
  constructor(race) {
    this.race = race;
    this.list = new Set();
    this.hook = (h) => { for (const p of this.list) p.step?.(h); };
    race.world.stepHooks.add(this.hook);
  }

  add(projectile) {
    const shooter = projectile.shooter;
    if (shooter) projectile.netId = `${shooter.netId ?? ''}:${(shooter.shots = (shooter.shots ?? 0) + 1)}`;
    this.list.add(projectile);
    this.race.net?.fired(projectile);
    return projectile;
  }

  /** Online: a shot by its number (its shooter's id and count). */
  byNetId(id) {
    for (const p of this.list) if (p.netId === id) return p;
    return null;
  }

  /** Each frame: hits, range, targets, sounds and effects following. */
  tick(dt) {
    for (const p of this.list) {
      if (p.tick(dt) === false) {
        this.list.delete(p);
        p.remove?.();
      }
    }
  }

  /** ExplosionDB `name` at `pos` (VuExplosionManager 0x1402a1710, the car's OnExplosion 0x140027850). */
  explode(name, pos, attacker) {
    const e = this.race.rules.explosions[name];
    if (!e) return;
    const R = e.OuterRadius ?? 0;
    for (const racer of this.race.racers) {
      if (racer.effects.untouchable) continue;
      const dist = boxDistance(racer.physics, pos);
      if (dist >= R) continue;
      // the car's OnExplosion: the camera shakes less further out; close in, the effect
      const t = ramp(dist, e.InnerRadius ?? 0, R);
      if (racer.player) {
        this.race.chase?.shake({ magnitude: (e.CamShakeMagnitude ?? 0) * (1 - t), frequency: e.CamShakeFrequency ?? 0,
          falloff: e.CamShakeFalloffTime ?? 0, priority: 0, time: (e.CamShakeFalloffTime ?? 0) + (e.CamShakeDuration ?? 0) }, true);
      }
      if (e.CarEffect && dist < (e.CarEffectDist ?? 0) && (attacker !== racer || e.CarEffectSelf)) racer.effects.apply(e.CarEffect, attacker);
      // the push: a speed by mass, less further out, never flatter than 45 degrees
      const I = e.Impulse ?? {};
      const car = racer.physics;
      const ti = ramp(dist, I.InnerRadius ?? 0, I.OuterRadius ?? 0);
      const s = ramp(car.mass, I.MinMass ?? 0, I.MaxMass ?? 0);
      const dv = ((1 - s) * (I.MinMassImpulse ?? 0) + s * (I.MaxMassImpulse ?? 0)) * MPH * (1 - ti);
      if (dv > 0) {
        const d = [car.P[0] - pos[0], car.P[1] - pos[1], car.P[2] - pos[2]];
        const h = Math.hypot(d[0], d[1]);
        const dir = normalize([d[0], d[1], Math.max(Math.abs(d[2]), h)]);
        car.kick((V) => { for (let i = 0; i < 3; i++) V[i] += dir[i] * dv; });
      }
    }
    this.race.drops?.explosion(pos, e);
    if (e.PfxSystem) this.race.pfx?.start(e.PfxSystem, { matrix: translation(pos) });
    if (e.AudioEvent) this.race.sounds.play(e.AudioEvent, pos);
  }

  dispose() {
    for (const p of this.list) p.remove?.();
    this.list.clear();
    this.race.world.stepHooks.delete(this.hook);
  }
}

// ---- the shots -----------------------------------------------------------------------------------

/** Where a shot starts (0x1401b82e0): the middle of the car's box, facing where the car points, laid
 * along the ground when a wheel is on it. { X, Y, Z, p } */
export function shootFrame(racer) {
  const car = racer.physics;
  const frame = { X: car.X, Y: car.Y, Z: car.Z, p: [...car.P] };
  if (car.contacts > 0) {
    const n = car.normal;
    Object.assign(frame, basis(cross(n, car.X), car.Z));
  }
  return frame;
}

/** Axes from a forward and an up (0x14024eae0): X = f x u, Z = X x f. */
function basis(f, u) {
  const r = cross(f, u);
  const up = cross(r, f);
  const lr = Math.hypot(...r); const lf = Math.hypot(...f); const lu = Math.hypot(...up);
  if (lr < 1e-9 || lf < 1e-9 || lu < 1e-9) return { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
  return { X: scale(r, 1 / lr), Y: scale(f, 1 / lf), Z: scale(up, 1 / lu) };
}

/** A frame turned `yaw` about its own Z (to the left) then pitched `pitch` about its X (nose up). */
export function turned(frame, yaw, pitch = 0) {
  const c = Math.cos(yaw); const s = Math.sin(yaw);
  let X = add(scale(frame.X, c), scale(frame.Y, s));
  let Y = add(scale(frame.X, -s), scale(frame.Y, c));
  let Z = frame.Z;
  if (pitch) {
    const cp = Math.cos(pitch); const sp = Math.sin(pitch);
    const Y2 = add(scale(Y, cp), scale(Z, sp));
    Z = add(scale(Y, -sp), scale(Z, cp));
    Y = Y2;
  }
  return { X, Y, Z, p: [...frame.p] };
}

/** The nearest car the shooter can aim at within `range` and inside the cone of half-angle cosine
 * `cosHalf` round its forward axis (0x1401b84c0). */
export function findTarget(race, shooter, range, cosHalf) {
  let best = null;
  let bestDistance = range;
  const from = shooter.physics.P;
  const Y = shooter.physics.Y;
  for (const c of race.racers) {
    if (c === shooter || !targetable(c)) continue;
    const d = sub(c.physics.P, from);
    const L = Math.hypot(...d);
    if (L >= bestDistance || L < 1e-6) continue;
    if (dot(d, Y) / L <= cosHalf) continue;
    best = c;
    bestDistance = L;
  }
  return best;
}

/** Can be hit by a projectile: not a ghost of either kind. Aimed at: and not crashing either. */
function hittable(racer) { return !racer.effects.untouchable; }
function targetable(racer) { return hittable(racer) && !racer.physics.crashed && !racer.effects.crashRequest; }

// ---- missiles ------------------------------------------------------------------------------------

/** VuDumbMissileEntity; with a target, VuHomingMissileEntity. */
export class Missile {
  constructor(race, data, shooter, frame, target = null) {
    this.race = race;
    this.data = data;
    this.shooter = shooter;
    this.target = target;
    this.homing = target !== null;            // a VuHomingMissileEntity: only when it had a target at launch
    this.speed = (data.Speed ?? 0) * MPH;
    this.gravity = (data.Gravity ?? 0) * G;
    this.frame = frame;
    this.pos = [...frame.p];
    this.vel = scale(frame.Y, this.speed);
    this.launch = [...this.vel];
    this.last = [...this.pos];
    this.travelled = 0;
    this.hit = null;                        // 'world' or the racer it hit
    this.cleared = false;                   // out of its own car's box
    this.ricochet = false;
    this.cosHalf = Math.cos(((data.TargetAcquisitionCone ?? 0) / 2) * DEG);
    this.matrix = new Array(16);
    this.pfx = data.LoopingPfx ? race.pfx?.start(data.LoopingPfx, { follow: () => this.#matrix() }) ?? null : null;
    const where = () => this.pos;
    this.sounds = [data.StartSfx, data.LoopingSfx].filter(Boolean).map((e) => race.sounds.play(e, where));
  }

  /** One physics step (0x1400682d0, 0x1400700a0). */
  step(h) {
    if (this.hit) return;
    const p0 = this.pos;
    let v = this.vel;
    let p1;
    if (this.target) {
      v = scale(normalize(sub(this.target.physics.P, p0)), this.speed);
      const pre = this.data.PreHomingRange ?? 0;
      if (this.travelled < pre) {
        const f = this.travelled / pre;
        v = add(scale(this.launch, 1 - f), scale(v, f));
      }
      p1 = add(p0, scale(v, h));
    } else {
      p1 = [p0[0] + v[0] * h, p0[1] + v[1] * h, p0[2] + v[2] * h - 0.5 * this.gravity * h * h];
      v = [v[0], v[1], v[2] - this.gravity * h];
    }
    // the ground within Altitute below: take away the part of the velocity into it (in z only)
    const world = this.race.world;
    const alt = this.data.Altitute ?? 0;
    const g = alt > 0 ? world.raycast(p1[0], p1[1], p1[2], 0, 0, -1, alt, true) : null;
    if (g && g.normal[2] > 0.707107) {
      const into = dot(g.normal, v);
      if (into < 0) v[2] -= into * g.normal[2];
    }
    v = scale(normalize(v), this.speed);
    const p2 = add(p0, scale(v, h));
    const move = sub(p2, p0);
    const length = Math.hypot(...move);
    if (length > 1e-9) {
      const w = world.raycast(p0[0], p0[1], p0[2], move[0] / length, move[1] / length, move[2] / length, length, true);
      if (w) {
        if (this.data.Ricochet && !this.homing) {
          v = sub(v, scale(w.normal, 2 * dot(w.normal, v)));
          this.ricochet = true;
        } else {
          this.hit = 'world';
        }
      }
      // a dropped crate in its way breaks and ends it (the flight ray hits obstacles too)
      if (!this.hit && this.race.drops?.missileHit(p0, p2, v)) this.hit = 'world';
    }
    this.frame = { ...basis(v, this.frame.Z), p: p2 };
    this.vel = v;
    this.pos = p2;
  }

  /** Once a frame (0x140067a90, 0x14006f6f0): the cars it crossed, its range, its target. */
  tick() {
    const cur = this.pos;
    const moved = dist2(this.last, cur) > 1.1754944e-38;
    const r = this.data.CarCollisionRadius ?? 0;
    if (moved && !this.hit) {
      let skip = false;
      if (!this.cleared) {
        if (segmentHitsBox(this.last, cur, this.shooter.physics, r)) skip = true;
        else this.cleared = true;
      }
      if (!skip) {
        for (const c of this.race.racers) {
          if (c === this.shooter || !hittable(c)) continue;
          if (segmentHitsBox(this.last, cur, c.physics, r)) {
            this.pos = [...c.physics.P];
            this.hit = c;
            break;
          }
        }
      }
    }
    if (!this.hit) {
      this.travelled += Math.sqrt(dist2(this.last, cur));
      if (this.travelled < (this.data.Range ?? 0)) {
        if (this.homing) this.#upkeep();
        if (this.ricochet) {
          if (this.data.RicochetSfx) this.race.sounds.play(this.data.RicochetSfx, [...cur]);
          this.ricochet = false;
        }
        this.last = [...cur];
        return true;
      }
    } else if (this.hit !== 'world') {
      if (this.hit.effects.hit(this.data.CarEffect, this.shooter)) this.race.net?.boom(this, this.hit);
      // online, another browser's car hit on this screen: its browser applies it (fair hits)
      else if (this.hit.remote) this.race.net?.claim(this.hit, this.shooter, this.data.CarEffect, this);
    }
    explode(this.race, this.data, this.#matrix(), this.pos, this.shooter);
    return false;
  }

  /** A homing missile's target: dropped when it turns ghost; without one, once clear of its own
   * car, the nearest aimable car in its cone. */
  #upkeep() {
    if (this.target && this.target.effects.untouchable) this.target = null;
    if (this.target || !this.cleared) return;
    let best = this.data.Range ?? 0;
    for (const c of this.race.racers) {
      if (c === this.shooter || !targetable(c)) continue;
      const d = sub(c.physics.P, this.pos);
      const L = Math.hypot(...d);
      if (L < best && L > 1e-6 && dot(d, this.frame.Y) / L > this.cosHalf) {
        this.target = c;
        best = L;
      }
    }
  }

  #matrix() {
    return frameMatrix(this.frame, this.matrix);
  }

  /** Online: it hit `racer` in that car's own browser: it blows up there on its next tick. */
  netHit(racer) {
    if (this.hit) return;
    this.hit = racer;
    this.pos = [...racer.physics.P];
  }

  remove() {
    this.pfx?.stop(false);
    for (const s of this.sounds) s.stop();
  }
}

/** The end of a missile (0x1400689f0): its EndPfx and EndSfx, and its Explosion. */
function explode(race, data, matrix, pos, shooter) {
  if (data.EndPfx) race.pfx?.start(data.EndPfx, { matrix: [...matrix] });
  if (data.EndSfx) race.sounds.play(data.EndSfx, [...pos]);
  if (data.Explosion) race.explode(data.Explosion, pos, shooter);
}

// ---- the Death Bat ---------------------------------------------------------------------------------

/** VuFirstMissileEntity (0x14006d440). */
export class DeathBat {
  constructor(race, data, shooter) {
    this.race = race;
    this.data = data;
    this.shooter = shooter;
    this.frame = shootFrame(shooter);
    this.pos = [...this.frame.p];
    this.speed = (data.Speed ?? 0) * MPH;
    this.s = shooter.state.s;
    this.target = null;
    this.cleared = false;
    this.cosHalf = Math.cos(((data.TargetAcquisitionCone ?? 0) / 2) * DEG);
    this.matrix = new Array(16);
    this.pfx = data.LoopingPfx ? race.pfx?.start(data.LoopingPfx, { follow: () => frameMatrix(this.frame, this.matrix) }) ?? null : null;
    this.sounds = [data.StartSfx, data.LoopingSfx].filter(Boolean).map((e) => race.sounds.play(e, () => this.pos));
  }

  tick(dt) {
    const race = this.race;
    // the leader: the car in front of the shooter nearest to first place
    if (!this.target && this.cleared) {
      const leader = race.leaderAhead(this.shooter);
      if (leader) {
        const d = sub(leader.physics.P, this.pos);
        const L = Math.hypot(...d);
        if (L < (this.data.HomingRange ?? 0) && dot(d, this.frame.Y) > this.cosHalf * L
            && !race.world.raycast(...this.pos, ...scale(d, 1 / L), L)) this.target = leader;
      }
    }
    const aim = this.target ? this.target.physics.P : lineAim(race, this, this.data.Altitute ?? 0);
    const v = scale(normalize(sub(aim, this.pos)), this.speed);
    this.frame = { ...basis(v, this.frame.Z), p: this.pos };
    const old = this.pos;
    this.pos = add(old, scale(v, dt));
    race.breakables?.smash(old, this.pos, 0, v);   // the props on its way break; it flies on
    this.frame.p = this.pos;
    const r = this.data.CarCollisionRadius ?? 0;
    let done = false;
    if (dist2(old, this.pos) > 0) {
      let skip = false;
      if (!this.cleared) {
        if (segmentHitsBox(old, this.pos, this.shooter.physics, r)) skip = true;
        else this.cleared = true;
      }
      if (!skip) {
        for (const c of race.racers) {
          if (c === this.shooter || !segmentHitsBox(old, this.pos, c.physics, r)) continue;
          if (hittable(c)) {
            const wasOut = c.effects.crashRequest || c.physics.crashed;
            c.effects.hit(this.data.CarEffect, this.shooter);
            if (c.remote) race.net?.claim(c, this.shooter, this.data.CarEffect, this);     // (fair hits)
            const out = c.effects.crashRequest || c.physics.crashed;
            if (!wasOut && out && c !== this.target && this.data.InnocentBystanderSfx) race.sounds.play(this.data.InnocentBystanderSfx, [...this.pos]);
          }
          if (c === this.target) {
            this.pos = [...c.physics.P];
            done = true;
          }
        }
      }
    }
    if (done) {
      explode(race, this.data, frameMatrix(this.frame, this.matrix), this.pos, this.shooter);
      return false;
    }
    return true;
  }

  remove() {
    this.pfx?.stop(false);
    for (const s of this.sounds) s.stop();
  }
}

/** Following the racing line (the game's track sectors, 0x14006d440): the point `alt` up, ahead of
 * the nearest point on the line by 4 x the distance from it + 1 m. Keeps its place along the line. */
function lineAim(race, flyer, alt) {
  const line = race.track.line;
  const at = line.follow(TMP_V.set(-flyer.pos[0], flyer.pos[2], flyer.pos[1]), flyer.s);
  flyer.s = at.s;
  const q = line.point(at.s, 0, TMP_Q);
  const ahead = line.point(at.s + 1, 0, TMP_A);
  const qv = [-q.x, q.z, q.y];
  const dir = normalize([-(ahead.x - q.x), ahead.z - q.z, ahead.y - q.y]);
  const k = 4 * Math.hypot(...sub(flyer.pos, qv)) + 1;
  return [qv[0] + dir[0] * k, qv[1] + dir[1] * k, qv[2] + dir[2] * k + alt];
}

// ---- the Earth Strike ------------------------------------------------------------------------------

/** VuEarthStrikeEntity (0x14006aca0, 0x14006a230): along the ground, cracking it. */
export class EarthStrike {
  constructor(race, data, shooter) {
    this.race = race;
    this.data = data;
    this.shooter = shooter;
    this.frame = shootFrame(shooter);
    this.pos = [...this.frame.p];
    this.speed = (data.Speed ?? 0) * MPH;
    this.gravity = (data.Gravity ?? 0) * G;
    this.vel = scale(this.frame.Y, this.speed);
    this.last = [...this.pos];
    this.travelled = 0;
    this.stopped = false;
    this.matrix = new Array(16);
    this.pfxMatrix = new Array(16);
    this.pfx = data.LoopingPfx ? race.pfx?.start(data.LoopingPfx, { follow: () => this.pfxMatrix }) ?? null : null;
    frameMatrix(this.frame, this.pfxMatrix);
    this.sounds = [data.StartSfx, data.LoopingSfx].filter(Boolean).map((e) => race.sounds.play(e, () => this.pos));
    // SurfaceTableDB TireTracks EarthStrike: the cracks' texture
    this.track = race.props?.track({ texture: 'pfx/textures/Powerup/EarthStrike_Crack.png', width: data.TireTrackWidth ?? 0.25,
      scaleV: data.TireTrackScaleV ?? 1, fadeTime: data.TireTrackFadeTime ?? 0.25 }) ?? null;
  }

  step(h) {
    if (this.stopped) return;
    const world = this.race.world;
    const p0 = this.pos;
    const p1 = [p0[0] + this.vel[0] * h, p0[1] + this.vel[1] * h, p0[2] + this.vel[2] * h - 0.5 * this.gravity * h * h];
    let v = [this.vel[0], this.vel[1], this.vel[2] - this.gravity * h];
    const alt = this.data.Altitute ?? 0;
    const g = world.raycast(p1[0], p1[1], p1[2], 0, 0, -1, alt, true);
    if (g && g.normal[2] > 0.707107) {
      const into = dot(g.normal, v);
      if (into < 0) v[2] -= into * g.normal[2];
    }
    v = scale(normalize(v), this.speed);
    const p2 = add(p0, scale(v, h));
    const move = sub(p2, p0);
    const length = Math.hypot(...move);
    if (length > 1e-9 && world.raycast(p0[0], p0[1], p0[2], move[0] / length, move[1] / length, move[2] / length, length, true)) this.stopped = true;
    this.frame = { ...basis(v, this.frame.Z), p: p2 };
    this.vel = v;
    this.pos = p2;
  }

  tick() {
    const cur = this.pos;
    const r = this.data.CollisionRadius ?? 1;
    if (dist2(this.last, cur) > 0) {
      this.race.breakables?.smash(this.last, cur, r, this.vel, 16);     // the props it runs through break
      for (const c of this.race.racers) {
        if (c === this.shooter || !hittable(c)) continue;
        if (!segmentHitsBox(this.last, cur, c.physics, r)) continue;
        if (c.remote) this.race.net?.claim(c, this.shooter, this.data.CarEffect, this);  // (fair hits)
        else c.effects.apply(this.data.CarEffect, this.shooter);
      }
    }
    if (!this.stopped) {
      this.travelled += Math.sqrt(dist2(this.last, cur));
      if (this.travelled < (this.data.Range ?? 0)) {
        // the crack on the ground below (a 2 x Altitute probe)
        const alt = this.data.Altitute ?? 0;
        const g = this.race.world.raycast(cur[0], cur[1], cur[2], 0, 0, -1, 2 * alt, true);
        frameMatrix(this.frame, this.pfxMatrix);
        if (g && g.normal[2] > 0.707107) {
          const gp = [cur[0], cur[1], cur[2] - g.t];
          this.pfxMatrix[12] = gp[0]; this.pfxMatrix[13] = gp[1]; this.pfxMatrix[14] = gp[2];
          this.track?.add(gp, g.normal, this.vel);
        } else this.track?.add(null);
        this.last = [...cur];
        return true;
      }
    }
    explode(this.race, this.data, frameMatrix(this.frame, this.matrix), this.pos, this.shooter);
    return false;
  }

  remove() {
    this.pfx?.stop(false);
    for (const s of this.sounds) s.stop();
    this.track?.end();
  }
}

// ---- lightning -------------------------------------------------------------------------------------

/** VuLightningEntity (0x1400713f0, 0x140071b30, 0x140173b60). */
export class Lightning {
  constructor(race, data, shooter) {
    this.race = race;
    this.data = data;
    this.shooter = shooter;
    this.age = 0;
    this.target = shooter.effects.pick(() => findTarget(race, shooter, data.Range ?? 0, Math.cos(((data.TargetAcquisitionCone ?? 0) / 2) * DEG)));
    this.target?.effects.hit(data.CarEffect, shooter);
    const c = data.Color ?? {};
    this.mesh = boltMesh(data, new THREE.Color((c.R ?? 255) / 255, (c.G ?? 255) / 255, (c.B ?? 255) / 255));
    race.track.scene.add(this.mesh);
  }

  tick(dt) {
    this.age += dt;
    if (this.shooter.effects.ghost || this.shooter.physics.crashed || this.age > (this.data.LifeTime ?? 0)) return false;
    const start = this.shooter.physics.P;
    let end = this.target ? this.target.physics.P : add(start, scale(this.shooter.physics.Y, this.data.Range ?? 0));
    const d = sub(end, start);
    const L = Math.hypot(...d);
    if (L > 1e-6) {
      const w = this.race.world.raycast(...start, ...scale(d, 1 / L), L, true);
      if (w) end = add(start, scale(d, w.t / L));
    }
    this.race.breakables?.missileHit(start, end, [0, 0, 0]);          // a prop in the bolt's way breaks
    if (dt > 0) this.#bolt(start, end);
    return true;
  }

  /** The bolt (0x140173b60): the line split in two again and again, each middle moved at random
   * (Displacement, halved each time), drawn as a strip Width wide facing the camera. */
  #bolt(start, end) {
    const data = this.data;
    const n = 1 << Math.max(0, (data.Detail ?? 1) - 1);
    const bolts = Math.max(1, data.BoltCount ?? 1);
    const eye = this.race.camera.position;
    const eyeVu = [-eye.x, eye.z, eye.y];
    const positions = this.mesh.geometry.attributes.position.array;
    let o = 0;
    for (let b = 0; b < bolts; b++) {
      const P = new Array(n + 1);
      P[0] = start; P[n] = end;
      subdivide(P, 0, n, data.Displacement ?? 0);
      let side = [0, 0, 0];
      for (let i = 0; i <= n; i++) {
        if (i < n) side = scale(normalize(cross(sub(P[i + 1], P[i]), sub(P[i], eyeVu))), (data.Width ?? 0) / 2);
        for (const k of [1, -1]) {
          const v = gameToScene(add(P[i], scale(side, k)), TMP_V);
          positions[o++] = v.x; positions[o++] = v.y; positions[o++] = v.z;
        }
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }

  remove() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function subdivide(P, a, b, displacement) {
  const m = (a + b) >> 1;
  const r = () => (Math.random() - 0.5) * displacement;
  P[m] = [(P[a][0] + P[b][0]) / 2 + r(), (P[a][1] + P[b][1]) / 2 + r(), (P[a][2] + P[b][2]) / 2 + r()];
  if (m - a < 2) return;
  subdivide(P, a, m, displacement / 2);
  subdivide(P, m, b, displacement / 2);
}

/** Room for the bolts' strips: two points each side of every point along each bolt. */
function boltMesh(data, color) {
  const n = 1 << Math.max(0, (data.Detail ?? 1) - 1);
  const bolts = Math.max(1, data.BoltCount ?? 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bolts * (n + 1) * 2 * 3), 3));
  const index = [];
  for (let b = 0; b < bolts; b++) {
    const base = b * (n + 1) * 2;
    for (let i = 0; i < n; i++) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

// ---- the disco ball and the tiki curse -----------------------------------------------------------------

/** VuBestLineEffectEntity (0x1400650d0). */
export class BestLine {
  constructor(race, data, shooter) {
    this.race = race;
    this.data = data;
    this.shooter = shooter;
    this.frame = shootFrame(shooter);
    this.pos = [...this.frame.p];
    this.speed = (data.Speed ?? 0) * MPH;
    this.s = shooter.state.s;
    this.age = 0;
    this.fade = null;
    this.affected = new Set();
    this.matrix = new Array(16);
    this.pfx = data.LoopingPfx ? race.pfx?.start(data.LoopingPfx, { follow: () => frameMatrix(this.frame, this.matrix) }) ?? null : null;
    this.sounds = [data.StartSfx, data.LoopingSfx].filter(Boolean).map((e) => race.sounds.play(e, () => this.pos));
  }

  tick(dt) {
    const aim = lineAim(this.race, this, this.data.Altitute ?? 0);
    const v = scale(normalize(sub(aim, this.pos)), this.speed);
    this.pos = add(this.pos, scale(v, dt));
    this.frame = { ...basis(v, this.frame.Z), p: this.pos };
    const r2 = (this.data.CarApplyRadius ?? 0) ** 2;
    for (const c of this.race.racers) {
      if (c === this.shooter || this.affected.has(c)) continue;
      if (dist2(c.physics.P, this.pos) < r2) {
        c.effects.apply(this.data.CarEffect, this.shooter);
        this.affected.add(c);
      }
    }
    this.age += dt;
    if (this.fade === null) {
      if (this.age > (this.data.LifeTime ?? 0)) {
        this.fade = 0;
        this.pfx?.stop(true);
      }
    } else {
      this.fade += dt;
      const fadeTime = this.data.FadeTime ?? 0;
      if (this.fade > fadeTime) return false;
      for (const s of this.sounds) s.volume?.(1 - this.fade / fadeTime);
    }
    return true;
  }

  remove() {
    this.pfx?.stop(true);
    for (const s of this.sounds) s.stop();
  }
}

// ---- small maths -----------------------------------------------------------------------------------

/** Whether the segment p0-p1 crosses a car's box grown by r (0x14024dc70: the box's three axes and
 * their three crossings with the segment). */
export function segmentHitsBox(p0, p1, car, r) {
  const R = car.R;
  const h = car.halfExtents;
  const e = [h[0] + r, h[1] + r, h[2] + r];
  const a = sub(p0, car.P); const b = sub(p1, car.P);
  // into the car's axes (R's columns)
  const la = [R[0] * a[0] + R[3] * a[1] + R[6] * a[2], R[1] * a[0] + R[4] * a[1] + R[7] * a[2], R[2] * a[0] + R[5] * a[1] + R[8] * a[2]];
  const lb = [R[0] * b[0] + R[3] * b[1] + R[6] * b[2], R[1] * b[0] + R[4] * b[1] + R[7] * b[2], R[2] * b[0] + R[5] * b[1] + R[8] * b[2]];
  const c = [(la[0] + lb[0]) / 2, (la[1] + lb[1]) / 2, (la[2] + lb[2]) / 2];
  const w = [(lb[0] - la[0]) / 2, (lb[1] - la[1]) / 2, (lb[2] - la[2]) / 2];
  const aw = w.map(Math.abs);
  for (let i = 0; i < 3; i++) if (Math.abs(c[i]) > e[i] + aw[i]) return false;
  if (Math.abs(c[1] * w[2] - c[2] * w[1]) > e[1] * aw[2] + e[2] * aw[1]) return false;
  if (Math.abs(c[2] * w[0] - c[0] * w[2]) > e[0] * aw[2] + e[2] * aw[0]) return false;
  if (Math.abs(c[0] * w[1] - c[1] * w[0]) > e[0] * aw[1] + e[1] * aw[0]) return false;
  return true;
}

/** How far a point is from a car's box (0 inside). */
function boxDistance(car, p) {
  const R = car.R;
  const d = sub(p, car.P);
  let out = 0;
  for (let i = 0; i < 3; i++) {
    const l = R[i] * d[0] + R[3 + i] * d[1] + R[6 + i] * d[2];
    const over = Math.abs(l) - car.halfExtents[i];
    if (over > 0) out += over * over;
  }
  return Math.sqrt(out);
}

/** 0 at or under a, 1 at or past b, straight between. */
function ramp(x, a, b) {
  if (x <= a) return 0;
  if (x >= b) return 1;
  return (x - a) / (b - a);
}

/** A frame { X, Y, Z, p } as a column-major matrix. */
function frameMatrix(f, out) {
  out[0] = f.X[0]; out[1] = f.X[1]; out[2] = f.X[2]; out[3] = 0;
  out[4] = f.Y[0]; out[5] = f.Y[1]; out[6] = f.Y[2]; out[7] = 0;
  out[8] = f.Z[0]; out[9] = f.Z[1]; out[10] = f.Z[2]; out[11] = 0;
  out[12] = f.p[0]; out[13] = f.p[1]; out[14] = f.p[2]; out[15] = 1;
  return out;
}

function translation(p) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1];
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dist2(a, b) { return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; }
function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

const TMP_V = new THREE.Vector3();
const TMP_Q = new THREE.Vector3();
const TMP_A = new THREE.Vector3();
