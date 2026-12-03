// What every car's wheels leave behind, as the game's car does it once a frame for every car:
// - Tyre tracks (tire-marks.js): each wheel lays its own (VuCarEntity 0x14002a140 updates the
//   wheel's track, made by VuCarWheel 0x140062e00 from WheelDB: Tire Track Width, Min Dist, Min
//   Vel, and the wheel model's tread offset), with: on the ground (the wheel's look at the ground,
//   and not on a body flagged 1: the web's rays only meet the track), sliding (its tyre's grip
//   gave out in the last physics step: sideways, spinning or locked; car.js #suspension), the
//   surface under it (or the one an effect puts under all four tyres: oily tyres Oil, frozen Ice,
//   0x1400496f0), the contact point, the ground's normal, the point's velocity, the light under
//   the car (the car's +0x9b8, read from its level's light map; 1 here: the web's cars aren't
//   shaded by it either) and the tyre's width scale (spiked tyres' WheelScaleX, the wheel's +0x130).
// - Dust and debris (the car's pfx controller, 0x14005da20 from 0x14005cc60): per wheel, the
//   surface's effects (SurfaceTableDB, VuCollisionManager 0x1401825d0): Car/WheelDrive/<WheelDrivePfx>
//   on while the car goes faster than 10 mph and the wheel is on the ground with its tyre gripping;
//   Car/WheelSlide/<WheelSlidePfx> on while its tyre slides and it isn't in water; both swapped
//   (the old one gone at once) when the wheel touches another surface. Car/PowerSlide (CarDB Default
//   Pfx) at every wheel while the car power slides. Each sits at the bottom of its tyre as drawn,
//   turned with the car and the wheel's steering, its particles given that point's velocity.
// - All cars: the ones another browser drives (online) too. Their wheels' contact and surface come
//   from the looks at the ground their tick still makes; their tyres' sliding from the net state if
//   it carries it (netCar.wheelSlip, netCar.slide), else from the game's own tests on how the car
//   moves here (see remoteSlip); their power slide only from the net state.
// A wheel put somewhere else (back on the track, swapped) starts a new ribbon: a jump of more than
// 2 m a physics step (car.js's TELEPORT, 180 m/s) ends the old one (web; the game would join them).
// The web's pfx handles can't start again once stopped: a wheel's effect, once started, keeps
// running, its fountains taken out of every camera's Spawn Distance while it is off (these
// effects have no Soft Kill Fade or Duration: a stopped one and one spawning nothing look alike,
// the particles out living on either way).
import { matrix } from '../physics/car.js';
import { TireMarks } from './tire-marks.js';

const MIN_SPEED = 4.4704;          // m/s (10 mph): the drive dust only faster than this (0x14005da20)
const LIGHT = 1;                   // the light under the car: full (see above)
const TELEPORT = 2;                // m a physics step: a wheel moved further was put there (car.js)
const MPH = 0.44704;
// where a wheel's effect waits while off: out of every camera's Spawn Distance (they are 500 m at most)
const PARKED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1e7, 1];

export class WheelEffects {
  /** race: the Race (racers, pfx, track, world); data: physics.json; rules: powerups.json. */
  constructor(race, data, rules) {
    this.race = race;
    this.marks = data.tireTracks ? new TireMarks(data.tireTracks, race.pfx.library, race.track.scene, race.racers.length) : null;
    const pfx = rules.carPfx ?? {};
    this.driveNames = pfx.wheelDrive ?? {};
    this.slideNames = pfx.wheelSlide ?? {};
    this.powerSlideName = pfx.powerSlide ?? null;
    this.surfaceNames = race.track.info.collision?.surfaces ?? [];
    this.oil = data.surfaces?.Oil;
    this.ice = data.surfaces?.Ice;
    this.cars = race.racers.map((racer) => new CarWheels(this, racer));
    this.counts = { drive: 0, slide: 0, powerSlide: 0, sliding: 0 };   // effects on, tyres sliding (last frame)
  }

  /** Once the tracks' textures are there (a promise; the effects' are the pfx preload's). */
  ready() {
    return this.marks?.ready() ?? Promise.resolve();
  }

  /** Once a frame, after the cars are placed for drawing and before the particles run: the
   * wheels' tracks and effects, the tracks faded and built for `camera`. dt: the race's time
   * this frame (0 while paused). */
  update(dt, camera) {
    const c = this.counts;
    c.drive = 0; c.slide = 0; c.powerSlide = 0; c.sliding = 0;
    const maxJump = TELEPORT * Math.max(1, dt / this.race.world.fixedStep);
    for (const car of this.cars) car.update(dt, maxJump);
    if (!this.marks) return;
    this.marks.tick(dt);
    this.marks.draw(camera);
  }

  /** For testing: the tracks' pools and the effects on. */
  stats() {
    return { ...(this.marks?.stats() ?? {}), ...this.counts };
  }

  dispose() {
    this.marks?.dispose();
    this.cars = [];
  }
}

/** One car's four wheels: their tracks and effects. */
class CarWheels {
  constructor(fx, racer) {
    this.fx = fx;
    this.racer = racer;
    this.gone = false;
    this.pose = { p: [0, 0, 0], q: [0, 0, 0, 1] };
    this.R = new Array(9);
    this.com = [0, 0, 0];
    this.wheels = racer.physics.wheels.map((w) => {
      const t = w.track ?? {};
      const ws = {
        w,
        track: fx.marks?.track({ width: t.width, minDist: t.minDist, minVel: t.minVel, offset: t.offset }) ?? null,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],   // the bottom of its tyre, game axes
        point: [0, 0, 0],
        velocity: [0, 0, 0],
        last: [0, 0, 0],
        surface: null,                   // the surface its effects are for (the controller's +0xd0)
        drive: slot(), slide: slot(), power: slot(),
      };
      for (const s of [ws.drive, ws.slide, ws.power]) s.follow = () => (s.on ? ws.matrix : PARKED);
      return ws;
    });
  }

  update(dt, maxJump) {
    const { fx, racer } = this;
    if (racer.gone) {                          // online: its player left
      if (!this.gone) {
        this.gone = true;
        for (const ws of this.wheels) {
          if (ws.track) fx.marks.drop(ws.track);
          for (const s of [ws.drive, ws.slide, ws.power]) s.handle?.stop(true);
        }
      }
      return;
    }
    const car = racer.physics;
    // the car as drawn (its model origin O, rotation R: columns its axes), its centre of mass
    const pose = car.pose(racer.alpha ?? 1, this.pose);
    const O = pose.p;
    const R = matrix(pose.q, this.R);
    const com = this.com;
    for (let i = 0; i < 3; i++) com[i] = O[i] + R[i * 3] * car.com[0] + R[i * 3 + 1] * car.com[1] + R[i * 3 + 2] * car.com[2];
    const V = car.V; const W = car.W;
    const fast = Math.hypot(V[0], V[1], V[2]) > MIN_SPEED;
    // the surface an effect puts under the tyres (victims.js: oil or ice), known by its grip
    const grip = car.surfaceGrip;
    const forced = grip === null || grip === undefined ? null : grip === fx.oil ? 'Oil' : grip === fx.ice ? 'Ice' : null;
    const remote = !!racer.remote;
    const net = remote ? racer.netCar : null;
    const powerSliding = remote ? !!net?.slide : car.slide != null;
    const widthScale = racer.wheelWidth ?? 1;
    const counts = fx.counts;
    const pfx = fx.race.pfx;
    for (let i = 0; i < this.wheels.length; i++) {
      const ws = this.wheels[i];
      const w = ws.w;
      const contact = !!w.contact;
      const surface = contact ? forced ?? fx.surfaceNames[w.surface] ?? null : null;
      // the bottom of the tyre (the hub, down its suspension and radius), the effects' frame
      // turned with the wheel's steering about the car's up axis
      const lx = w.hub[0]; const ly = w.hub[1]; const lz = w.hub[2] + w.position - w.radius * car.wheelScale;
      const p = ws.point;
      p[0] = O[0] + R[0] * lx + R[1] * ly + R[2] * lz;
      p[1] = O[1] + R[3] * lx + R[4] * ly + R[5] * lz;
      p[2] = O[2] + R[6] * lx + R[7] * ly + R[8] * lz;
      const cs = Math.cos(w.steer ?? 0); const sn = Math.sin(w.steer ?? 0);
      const M = ws.matrix;
      M[0] = R[0] * cs + R[1] * sn; M[1] = R[3] * cs + R[4] * sn; M[2] = R[6] * cs + R[7] * sn;
      M[4] = R[1] * cs - R[0] * sn; M[5] = R[4] * cs - R[3] * sn; M[6] = R[7] * cs - R[6] * sn;
      M[8] = R[2]; M[9] = R[5]; M[10] = R[8];
      M[12] = p[0]; M[13] = p[1]; M[14] = p[2];
      // its velocity: the car's at that point
      const rx = p[0] - com[0]; const ry = p[1] - com[1]; const rz = p[2] - com[2];
      const v = ws.velocity;
      v[0] = V[0] + W[1] * rz - W[2] * ry;
      v[1] = V[1] + W[2] * rx - W[0] * rz;
      v[2] = V[2] + W[0] * ry - W[1] * rx;
      const slip = contact && (remote
        ? (net?.wheelSlip !== undefined ? ((net.wheelSlip >> i) & 1) === 1 : remoteSlip(car, w, p, com, v, fx.race.world))
        : w.sliding || w.spinning || w.locked);
      if (slip) counts.sliding++;
      // the track
      if (ws.track) {
        const L = ws.last;
        if (fx.marks.laying(ws.track) && Math.hypot(p[0] - L[0], p[1] - L[1], p[2] - L[2]) > maxJump) fx.marks.cut(ws.track);
        fx.marks.update(ws.track, contact, slip, surface, p, car.normal, v, LIGHT, widthScale);
      }
      ws.last[0] = p[0]; ws.last[1] = p[1]; ws.last[2] = p[2];
      // the effects: another surface under the wheel swaps them, the old ones gone at once
      if (contact && surface !== ws.surface) {
        ws.surface = surface;
        swap(ws.drive, fx.driveNames[surface] ?? null);
        swap(ws.slide, fx.slideNames[surface] ?? null);
      }
      if (toggle(pfx, ws.drive, fast && contact && !slip, v)) counts.drive++;
      if (toggle(pfx, ws.slide, slip && !underWater(car, p), v)) counts.slide++;
      ws.power.name = fx.powerSlideName;
      if (toggle(pfx, ws.power, powerSliding, v)) counts.powerSlide++;
    }
  }
}

/** A wheel's effect: its name, the running effect once started, whether it is on. */
function slot() {
  return { name: null, handle: null, on: false, follow: null };
}

/** Another surface's effect (or none): the old one is gone with its particles (0x140290160). */
function swap(s, name) {
  if (s.name === name && !s.handle) return;
  s.handle?.stop(false);
  s.handle = null;
  s.name = name;
  s.on = false;
}

/** On or off (the game starts a stopped effect again, or stops a running one softly); the velocity
 * its new particles get. Whether it is on. */
function toggle(pfx, s, on, velocity) {
  if (on && !s.on && s.name && (!s.handle || s.handle.finished)) {
    s.handle = pfx.start(s.name, { follow: s.follow }, { velocity });
  }
  s.on = on;
  if (on && s.handle) s.handle.setVelocity(velocity);
  return on && !!s.handle;
}

const WATER_P = [0, 0, 0];
const WATER_H = [0];
const WATER_F = [0, 0, 0];

/** Whether the tyre's bottom is under water (or lava): the slide's dust stops there (the
 * wheel's +0x128, 0x14002a140). */
function underWater(car, p) {
  const surfaces = car.fluids?.surfaces;
  if (!surfaces) return false;
  WATER_P[0] = p[0]; WATER_P[1] = p[1]; WATER_P[2] = p[2];
  surfaces.heights(WATER_P, 1, WATER_H, WATER_F, p[0], p[1], p[2], 0, p[2]);
  return p[2] < WATER_H[0];
}

/** Whether a tyre slides on a car another browser drives, from how it moves here, by the game's
 * own tests (car.js #suspension, 0x1400613a0): sideways, the impulse that would take a fifth of
 * the contact's sideways speed away (Bullet's resolveSingleBilateral) beyond what the tyre's grip
 * gives in a step; along, the engine's drive for the gear and throttle its browser sends beyond
 * the grip. Its brakes (a locked tyre) and a power slide's softer grip aren't known here. */
function remoteSlip(car, w, p, com, v, world) {
  const n = car.normal; const R = car.R;
  const xd = R[0] * n[0] + R[3] * n[1] + R[6] * n[2];
  let ax = R[0] - n[0] * xd; let ay = R[3] - n[1] * xd; let az = R[6] - n[2] * xd;
  const al = Math.hypot(ax, ay, az) || 1;
  ax /= al; ay /= al; az /= al;
  const rx = p[0] - com[0]; const ry = p[1] - com[1]; const rz = p[2] - com[2];
  const cx = ry * az - rz * ay; const cy = rz * ax - rx * az; const cz = rx * ay - ry * ax;
  let angular = 0;
  for (let j = 0; j < 3; j++) {
    const l = R[j] * cx + R[3 + j] * cy + R[6 + j] * cz;
    angular += l * l * car.invInertia[j];
  }
  const side = Math.abs((0.2 * (v[0] * ax + v[1] * ay + v[2] * az)) / (car.invMass + angular));
  const quarterWeight = -world.gravity[2] * car.mass * 0.25;
  const grip = (car.surfaceGrip ?? world.grip[w.surface] ?? 0) * car.spec.stats.traction * car.tractionScale;
  if (side > grip * w.lat * quarterWeight * world.fixedStep) return true;
  const e = car.spec.engine;
  const boosted = car.boost.count > 0;
  const forward = car.V[0] * R[1] + car.V[1] * R[4] + car.V[2] * R[7];
  const top = (boosted ? car.boost.maxSpeed : e.maxSpeed) * MPH;
  const drive = forward < top ? car.maxTorque * (boosted ? car.boost.power : 1) * (car.ratios[car.gear] ?? 0) * (car.throttle ?? 0) : 0;
  return drive * 0.25 > grip * w.long * quarterWeight;
}
