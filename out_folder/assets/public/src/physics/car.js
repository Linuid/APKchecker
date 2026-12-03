// A car's driving physics, ported from the game's own code (the Windows build's VuCarEntity,
// VuCarChassis, VuCarEngine, VuCarSuspension and VuCarWheel, read from the exe). The numbers are
// the car's own (physics.json, from CarDB, WheelDB and the Cars stats sheet at 1000 HP).
//
// The body is a Bullet rigid body (world.js): a box the size of the car's Collision Aabb, its
// centre of mass in the box's middle. Each physics step (1/90 s) the car:
// - Chassis: drags against its speed (Drag Coeff x v^2, times the share of the wheels on the
//   ground), damps its turning about each of its axes (Stability), and steers by setting how fast
//   it turns about its own up axis: -s|s| times a rate between Slow and Fast Steering Speed
//   (deg/s, by the speed) times the car's Steering stat, or Air Steering Speed in the air. In the
//   air it also springs itself level, its nose as well as its roll (Airborne Spring Coeff), and
//   turns its path towards where it points (Airborne Control Coeff).
// - Suspension: casts a ray down from each wheel's hub (Bullet's world is raycast here, the
//   track's triangles give the surface). A wheel on the ground pushes up with its spring (Upper /
//   Lower Spring Coeff by the compression) and damper plus a quarter of the car's weight, holds the
//   car sideways (Bullet's resolveSingleBilateral) and drives or brakes it along the ground, the
//   tyre forces limited by the grip: the surface's friction x the Traction stat x the tyre's Lat /
//   Long Friction Coeff x a quarter of the weight. Then the car's path is turned towards where it
//   points (Power Slide Coeff), and a car on one side's wheels is kept from rolling over.
// Each frame the car also looks at its wheels (which touch the ground, the ground's slope, the
// drawn suspension), runs its engine (automatic gears; the drive force is the torque of Max Power
// at Max RPM times the gear's ratio, to Max Speed), its power slide and its recovery timers.
const MPH = 0.44704;                  // metres a second in a mile an hour
const DEG = Math.PI / 180;
const EPSILON = 1.1920929e-7;
const RAY_EXTRA = 5;                  // the suspension rays reach 5 m below the wheels (VuCarSuspension)
const POWER_SLIDE_SPEED = 22.352;     // m/s (50 mph): the slowest a power slide starts or lasts
const POWER_SLIDE_END = 10 * DEG;     // the slip angle under which a slide ends once straightened up
const KINEMATIC = 2;                  // Bullet's CF_KINEMATIC_OBJECT: a body moved by hand (online, a remote car)
const TELEPORT = 2;                   // m in a step (180 m/s): a remote car put somewhere else, not driven there

export class CarPhysics {
  /** spec: physics.json's car; recovery: its recovery rules (speeds in mph). */
  constructor(world, spec, recovery) {
    this.world = world;
    this.spec = spec;
    this.recovery = recovery;
    const { min, max } = spec.aabb;
    this.com = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const size = [0, 1, 2].map((i) => max[i] - min[i]);
    this.halfExtents = size.map((v) => v / 2);        // the collision box, about the centre of mass
    this.mass = spec.mass;
    this.invMass = 1 / spec.mass;
    // the car's inertia: a box's, times its Inertia Factor (VuCarEntity)
    const k = (spec.mass / 12) * spec.inertiaFactor;
    this.inertia = [k * (size[1] ** 2 + size[2] ** 2), k * (size[0] ** 2 + size[2] ** 2), k * (size[0] ** 2 + size[1] ** 2)];
    this.invInertia = this.inertia.map((v) => 1 / v);
    this.body = world.addCar(this, size.map((v) => v / 2), spec.mass, this.inertia);

    const e = spec.engine;
    // VuCarEngine: the torque of Max Power at Max RPM (ft-lb to N m), and each gear's ratio (rad of
    // the engine per metre travelled) so that gear g tops out at Max Speed x g / gears
    this.maxTorque = ((e.maxPower * 5252) / e.maxRPM) * 1.3558179;
    this.ratios = [];
    for (let g = 1; g <= e.gearCount; g++) this.ratios.push((e.maxRPM * 2 * Math.PI) / (((e.maxSpeed * MPH * g) / e.gearCount) * 60));
    const s = spec.stats;
    const c = spec.chassis;
    this.slowSteering = c.slowSteeringSpeed * s.steering;     // VuCarChassis times the Steering stat
    this.fastSteering = c.fastSteeringSpeed * s.steering;
    this.airSteering = c.airSteeringSpeed * s.steering;

    this.wheels = spec.wheels.map((w) => ({
      ...w,
      drive: 0, brake: 0,             // the engine's force on this wheel (N)
      spinRate: 0, spin: 0,           // rad/s, rad
      contact: false,                 // the drawn wheel is on the ground
      position: w.lower,              // the drawn hub's offset from rest along the car's up axis
      squash: 1,
      steer: 0,                       // the drawn front wheel's angle (rad, + to the left)
      sliding: false, spinning: false, locked: false,
    }));
    // the state the game keeps
    this.input = { throttle: 0, steering: 0, slide: false };
    this.contacts = 0;                // wheels on the ground (the frame's look at the wheels)
    this.normal = [0, 0, 1];          // their average ground normal
    this.airTime = 0;
    this.gear = 0;
    this.rpm = e.minRPM;
    this.throttle = 0;                // the engine's throttle (for its sound)
    this.drive = 0;
    this.brake = 0;
    this.tractionFactor = 1;          // the suspension's power slide factors (1 and 0 out of a slide)
    this.slideCoeff = 0;
    this.steerFactor = 1;             // the chassis' steering factor
    this.slide = null;                // { direction, slip, time } while power sliding
    this.autoBrake = false;           // after the finish: brakes to a stop
    this.disabled = false;            // no throttle or steering (before the start)
    this.hold = null;                 // [x, y]: kept there (on the grid before the start)
    this.timers = { upsideDown: 0, stuck: 0 };
    // what the power-ups' effects do to the car (race/effects/): see those for when
    this.steerSign = 1;               // -1 while confused: the steering turns the other way
    // the chassis' steering error (oily tyres, ice, dancing): with count > 0 and on the ground, the
    // turning rate times `factor` and a wobble of `amount` every `interval` seconds
    this.steerError = { count: 0, factor: 1, amount: 0.5, interval: 2, phase: 0 };
    this.surfaceGrip = null;          // one surface's grip (oil, ice) for all four tyres, or null
    this.tractionScale = 1;           // times the tyres' grip: spiked tyres, super abilities 2, a tornado 0
    this.boost = { count: 0, maxSpeed: 0, power: 1 };   // the engine's boost: top speed (mph) and power while count > 0
    this.wheelScale = 1;              // the tyres' size (big tyres: twice)
    this.springFactor = 1;            // the suspension's springs and dampers (big tyres: 2 and 0)
    this.dampingFactor = 1;
    this.gravityFactor = 1;           // times the world's gravity on the body (low gravity)
    this.crashed = false;             // thrown by a hit: no control until it is put back
    this.yawLock = null;              // { q, angle, rate }: spun on the spot about its own up axis
    this.onStep = null;               // (h) => void, each physics step after the car's own forces
    this.touches = [];                // what it touched since the last frame: { other, normal, speed }
    this.fluids = null;               // CarFluids (physics/fluids.js): floating in water and lava
    this.revving = false;             // the grid's revs: race.js sets it for the countdown (PreGame)
    this.remote = null;               // online: driven in another browser (setRemote)
    // online: the drawn car's offset from the body (centre of mass moved by p, turned by q, the turn
    // also as a rotation vector r), so a correction towards the other browser's state fades in
    // instead of jumping; it springs back (velocities pv, rv), so the drawn car never jerks
    // (correct, fadeOffset)
    this.offset = { p: [0, 0, 0], pv: [0, 0, 0], q: [0, 0, 0, 1], r: [0, 0, 0], rv: [0, 0, 0], on: false };
    this.rev = { timer: 0, target: 0 };
    // the body's state, read once per step
    this.P = [0, 0, 0];
    this.R = [1, 0, 0, 0, 1, 0, 0, 0, 1];            // columns: the car's X, Y, Z axes
    this.V = [0, 0, 0];
    this.W = [0, 0, 0];
    this.previous = { p: [0, 0, 0], q: [0, 0, 0, 1] };
    this.current = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  }

  /** Puts the car (its model origin) at a place, facing `yaw` (radians about Z from the Y axis,
   * + to the left), still. */
  place(position, yaw) {
    const { Ammo } = this.world;
    const q = [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)];
    const R = matrix(q, []);
    const p = [0, 1, 2].map((i) => position[i] + R[i * 3] * this.com[0] + R[i * 3 + 1] * this.com[1] + R[i * 3 + 2] * this.com[2]);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(this.world.vector(0, ...p));
    const rotation = new Ammo.btQuaternion(q[0], q[1], q[2], q[3]);
    t.setRotation(rotation);
    this.body.setCenterOfMassTransform(t);
    this.body.getMotionState().setWorldTransform(t);
    this.body.setLinearVelocity(this.world.vector(0, 0, 0, 0));
    this.body.setAngularVelocity(this.world.vector(0, 0, 0, 0));
    this.body.clearForces();
    Ammo.destroy(rotation);
    Ammo.destroy(t);
    this.#read();
    this.previous.p = [...p]; this.previous.q = [...q];
    this.current.p = [...p]; this.current.q = [...q];
    this.gear = 0;
    this.slide = null;
    this.#endSlide();
    this.airTime = 0;
    this.timers.upsideDown = 0;
    this.timers.stuck = 0;
    for (const w of this.wheels) { w.spinRate = 0; w.position = w.lower; }
  }

  // ---- once a frame (the game's Decision tick) ------------------------------------------------

  /** input: { throttle -1..1 (brake below 0), steering -1..1 (+ right), slide: a power slide
   * tap this frame }. Returns what the recovery timers ask for: null, or a reason. */
  tick(dt, input) {
    this.input = input;
    if (this.remote) return this.#remoteTick(dt);
    this.#read();
    this.#lookAtWheels(dt);
    this.#wheelForces();
    this.#powerSlide(dt, input);
    this.airTime = this.contacts === 0 && !this.fluids?.wet ? this.airTime + dt : 0;   // not in the water
    if (this.revving) this.#rev(dt);
    else this.#engine();
    return this.#recoveryTimers(dt);
  }

  /** The steering and throttle the car takes: none before the start or while crashed; the steering
   * turned round while confused (the game's steering sign). */
  get steering() {
    if (this.remote) return this.input.steering;      // online: as its own browser steers it (confused or not)
    return this.disabled || this.crashed ? 0 : this.steerSign * this.input.steering;
  }

  get throttleInput() {
    if (this.autoBrake) {
      // VuCarEntity: after the finish, brake in step with the speed
      const vf = dot3(this.V, this.Y);
      return Math.max(-1, Math.min(1, -vf / (this.spec.engine.maxSpeed * MPH)));
    }
    if (this.remote) return this.input.throttle;
    return this.disabled || this.crashed ? 0 : this.input.throttle;
  }

  /** Moves the car (its model origin p, rotation q) keeping its motion: V and W (world axes) as
   * given (the Alien's swap). */
  setPose(p, q, V, W) {
    const { Ammo } = this.world;
    const R = matrix(q, []);
    const c = [0, 1, 2].map((i) => p[i] + R[i * 3] * this.com[0] + R[i * 3 + 1] * this.com[1] + R[i * 3 + 2] * this.com[2]);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(this.world.vector(0, ...c));
    const rotation = new Ammo.btQuaternion(q[0], q[1], q[2], q[3]);
    t.setRotation(rotation);
    this.body.setCenterOfMassTransform(t);
    this.body.getMotionState().setWorldTransform(t);
    this.body.setLinearVelocity(this.world.vector(0, ...V));
    this.body.setAngularVelocity(this.world.vector(1, ...W));
    Ammo.destroy(rotation);
    Ammo.destroy(t);
    this.#read();
    this.previous.p = [...c]; this.previous.q = [...q];
    this.current.p = [...c]; this.current.q = [...q];
  }

  /** The body's gravity: the world's times `factor` (low gravity). The suspension still carries a
   * quarter of the car's weight under the world's gravity each. */
  setGravityFactor(factor) {
    this.gravityFactor = factor;
    const g = this.world.gravity;
    this.body.setGravity(this.world.vector(0, g[0] * factor, g[1] * factor, g[2] * factor));
  }

  /** A contact this step (world.js): what (another car, a prop, null for the track), the normal
   * pointing at this car and the speed they close at along it. */
  contact(other, normal, speed) {
    if (this.touches.length < 32) this.touches.push({ other, normal, speed });
  }

  /** The hardest hit since the last frame not from below (the normal more than 60 degrees off the
   * car's up axis: a side, front or roof hit), or null. */
  get impact() {
    let best = null;
    for (const t of this.touches) {
      const up = t.normal[0] * this.R[2] + t.normal[1] * this.R[5] + t.normal[2] * this.R[8];
      if (up < 0.5 && (!best || t.speed > best.speed)) best = { ...t, up };
    }
    return best;
  }

  /** Changes the body's velocities now (between physics steps): change(V, W) edits them, world axes. */
  kick(change) {
    if (this.noKick) return;          // (online: an effect replayed on another browser's car)
    this.#read();
    change(this.V, this.W);
    const { world, body } = this;
    body.setLinearVelocity(world.vector(0, ...this.V));
    body.setAngularVelocity(world.vector(1, ...this.W));
  }

  get speed() { return Math.hypot(this.V[0], this.V[1], this.V[2]); }
  get forwardSpeed() { return dot3(this.V, this.Y); }
  get X() { return [this.R[0], this.R[3], this.R[6]]; }
  get Y() { return [this.R[1], this.R[4], this.R[7]]; }
  get Z() { return [this.R[2], this.R[5], this.R[8]]; }

  /** The model's origin and rotation for drawing, between the last two steps. */
  pose(alpha, out = { p: [0, 0, 0], q: [0, 0, 0, 1] }) {
    const a = this.previous; const b = this.current;
    slerp(a.q, b.q, alpha, out.q);
    const o = this.offset;
    if (o.on) mulQ(o.q, out.q, out.q);
    const R = matrix(out.q, TMP_R);
    for (let i = 0; i < 3; i++) {
      const p = a.p[i] + (b.p[i] - a.p[i]) * alpha + (o.on ? o.p[i] : 0);
      out.p[i] = p - (R[i * 3] * this.com[0] + R[i * 3 + 1] * this.com[1] + R[i * 3 + 2] * this.com[2]);
    }
    return out;
  }

  /** VuCarSuspension's look at the wheels (0x140060d20): a ray down each wheel's travel. Sets the
   * wheels on the ground, their average ground normal, and the drawn suspension. */
  #lookAtWheels(dt) {
    const { R } = this;
    const O = this.#origin(TMP_O);
    let contacts = 0;
    let nx = 0; let ny = 0; let nz = 0;
    const rate = this.spec.suspension.visualExtensionRate;
    const r = this.wheelScale;
    for (const w of this.wheels) {
      const radius = w.radius * r;
      const [hx, hy, hz] = hubWorld(O, R, w.hub, TMP_H);
      const zx = R[2]; const zy = R[5]; const zz = R[8];
      const length = w.upper - w.lower + radius;
      const hit = this.world.raycast(hx + zx * w.upper, hy + zy * w.upper, hz + zz * w.upper, -zx, -zy, -zz, length);
      w.contact = Boolean(hit);
      w.squash = 1;
      if (!hit) {
        w.position = Math.max(w.lower, w.position - dt * rate);
        continue;
      }
      contacts++;
      nx += hit.normal[0]; ny += hit.normal[1]; nz += hit.normal[2];
      const f = hit.t / length;
      let position = (w.lower - radius) * f + (1 - f) * w.upper + radius;
      if (position > w.upper) {               // pushed past the top: the tyre squashes
        w.squash = ((w.upper - position) * 0.5 + radius) / radius;
        position = (w.upper + position) * 0.5;
      }
      w.position = position;
      w.surface = hit.surface;
    }
    this.landed = this.contacts === 0 && contacts > 0;     // came down this frame (big tyres bounce)
    this.contacts = contacts;
    const n = Math.hypot(nx, ny, nz);
    if (n <= EPSILON) this.normal = [0, 0, 1];
    else this.normal = [nx / n, ny / n, nz / n];
    for (const w of this.wheels) w.spin += dt * w.spinRate;
  }

  /** VuCarEntity (0x14002a140): the engine's drive and brake shared by the four wheels, and the
   * front wheels' drawn angle: the steering times Max Steering Angle, faded in with the first
   * metre a second of forward speed, and during a power slide turned into the slide. */
  #wheelForces() {
    const maxSteer = this.spec.maxSteeringAngle * DEG;
    const fwd = Math.max(-1, Math.min(1, dot3(this.Y, this.V)));
    for (const w of this.wheels) {
      if (w.front) {
        let angle = fwd * this.steering * -maxSteer;
        if (this.slide) {
          const slip = Math.min(this.slide.slip, maxSteer);
          const k = Math.min(this.slide.time * 4, 1);
          angle = Math.max(-maxSteer, slip) * k + (1 - k) * angle;
        }
        w.steer = angle;
      }
      w.drive = (this.autoBrake ? 0 : this.drive) * 0.25;
      w.brake = (this.autoBrake ? this.spec.engine.maxBrakingForce : this.brake) * 0.25;
    }
  }

  /** VuCarEntity (0x14002ae40, 0x14002b0f0): a tap of power slide while steering hard at speed on
   * the ground starts one; the car's Power Slide factors then soften the grip, pull the path
   * round and steer faster, until it straightens up or slows down. */
  #powerSlide(dt, input) {
    const s = this.steering;
    const speed = this.speed;
    if (!this.slide) {
      if (!input.slide || this.contacts === 0 || Math.abs(s) <= 0.5 || speed <= POWER_SLIDE_SPEED) return;
      this.slide = { direction: s > 0.5 ? 1 : -1, slip: this.#slipAngle(), time: 0 };
      this.tractionFactor = this.spec.powerSlide.traction;
      this.slideCoeff = this.spec.powerSlide.coeff;
      this.steerFactor = this.spec.powerSlide.steering;
      return;
    }
    this.slide.slip = this.#slipAngle();
    this.slide.time += dt;
    const straight = this.contacts !== 0 && Math.abs(s) < 0.5 && this.slide.direction * this.slide.slip < POWER_SLIDE_END;
    if (straight || !(speed >= POWER_SLIDE_SPEED && this.slide.direction * s >= -0.5)) this.#endSlide();
  }

  #endSlide() {
    this.slide = null;
    this.tractionFactor = 1;
    this.slideCoeff = 0;
    this.steerFactor = 1;
  }

  /** The angle between where the car points and where it goes, along the ground (0x14002d5f0);
   * + when it goes to the left of where it points. */
  #slipAngle() {
    if (this.contacts === 0) return 0;
    const n = this.normal;
    const v = sub3(this.V, scale3(n, dot3(n, this.V)));
    const y = sub3(this.Y, scale3(n, dot3(n, this.Y)));
    const lv = Math.hypot(...v);
    const ly = Math.hypot(...y);
    if (lv * lv <= EPSILON || ly * ly <= EPSILON) return 0;
    const vn = scale3(v, 1 / lv);
    const yn = scale3(y, 1 / ly);
    const sign = dot3(cross3(yn, vn), n) < 0 ? -1 : 1;
    return Math.acos(Math.min(1, dot3(yn, vn))) * sign;
  }

  /** VuCarEngine (0x14005aea0, 0x14005b170): in the air, no drive; on the ground, the gear for the
   * forward speed (up at Max RPM, down when the lower gear has Headroom RPM to spare), the drive
   * force (full torque times the gear's ratio, times the throttle, none past Max Speed or backing
   * up past Max Reverse Speed) and the brake (Max Braking Force times the brake). */
  #engine() {
    const e = this.spec.engine;
    const t = this.throttleInput;
    if (this.contacts === 0) {
      const up = Math.max(t, 0);
      this.drive = 0;
      this.brake = 0;
      this.throttle = up * 0.5;
      this.rpm = (1 - up) * e.minRPM + e.maxRPM * 1.05 * up;
      return;
    }
    const vf = dot3(this.Y, this.V);
    const rpmAt = (gear) => (Math.abs(vf) * 60 * this.ratios[gear]) / (2 * Math.PI);
    let rpm;
    if (vf < 0) rpm = rpmAt(this.gear);
    else {
      for (;;) {
        rpm = rpmAt(this.gear);
        if (e.maxRPM < rpm) {
          if (this.gear === this.ratios.length - 1) break;
          this.gear++;
        } else if (this.gear === 0 || e.maxRPM < rpmAt(this.gear - 1) + e.headroomRPM) break;
        else this.gear--;
      }
    }
    rpm = Math.max(rpm, e.minRPM);
    this.rpm = rpm > e.maxRPM ? (e.maxRPM + rpm) * 0.5 : rpm;
    // a boost (VuCarEngine 0x14005b170): its top speed and power while it lasts
    const boosted = this.boost.count > 0;
    let force = vf < (boosted ? this.boost.maxSpeed : e.maxSpeed) * MPH ? this.maxTorque * (boosted ? this.boost.power : 1) : 0;
    force *= this.ratios[this.gear] * t;
    this.brake = Math.max(-t, 0) * e.maxBrakingForce;
    this.drive = force < 0 && vf < -(e.maxReverseSpeed * MPH) ? 0 : force;
    this.throttle = Math.max(t, 0);
  }

  /** VuCarEntity's recovery timers (0x140028f70), with ConstantDB Car's rules: upside down (tipped
   * past 60 degrees, below its speed) or stuck (full throttle, below its speed) for long enough;
   * fallen far below the track. The race does the recovering. */
  #recoveryTimers(dt) {
    const r = this.recovery;
    const speed = this.speed;
    this.timers.upsideDown = this.R[8] < 0.5 && speed < r.upsideDownSpeed * MPH ? this.timers.upsideDown + dt : 0;
    this.timers.stuck = this.throttleInput > 0.9 && speed < r.stuckSpeed * MPH && !this.disabled ? this.timers.stuck + dt : 0;
    if (this.timers.upsideDown > r.upsideDownTime) return 'upside down';
    if (this.timers.stuck > r.stuckTime) return 'stuck';
    if (this.P[2] < this.world.mesh.lowest - 20 || this.P[2] < -100) return 'fell';
    return null;
  }

  // ---- once a physics step (the game's onDynamicsApplyForces) --------------------------------

  beforeStep(h) {
    if (this.remote && this.remote.mode !== 'sim') {       // moved where the other browser says, no forces of its own
      const pose = this.remote.next(h);
      if (pose) this.#kinematic(pose);
      return;
    }
    this.#read();
    this.F = [0, 0, 0];
    this.T = [0, 0, 0];
    this.fluids?.step(this, h);       // the game's chassis puts in its water forces first (0x140056800)
    this.#chassis(h);
    if (this.revving && this.rpm < this.rev.target) {
      // VuCarEngine 0x14005b370: revving up rolls the body, 2 pi rad/s^2 about its -Y
      const k = -2 * Math.PI;
      this.#addInertiaTimes([this.R[1] * k, this.R[4] * k, this.R[7] * k]);
    }
    this.#suspension(h);
    if (this.hold) this.#holdStill();
    this.onStep?.(h);
    if (this.yawLock && !this.remote) this.#lockYaw();     // (online, another browser's spin is followed)
    const { world, body } = this;
    body.setLinearVelocity(world.vector(0, ...this.V));
    body.setAngularVelocity(world.vector(1, ...this.W));
    body.applyCentralForce(world.vector(2, ...this.F));
    body.applyTorque(world.vector(3, ...this.T));
  }

  /** After Bullet's step: the pose to draw from, the one before it kept to draw between. */
  afterStep() {
    const { previous, current } = this;
    for (let i = 0; i < 3; i++) previous.p[i] = current.p[i];
    for (let i = 0; i < 4; i++) previous.q[i] = current.q[i];
    this.#readPose(current);
  }

  /** The body's centre of mass and rotation, into { p, q }. */
  #readPose(out) {
    const t = this.body.getWorldTransform();
    const o = t.getOrigin();
    const q = t.getRotation();
    out.p[0] = o.x(); out.p[1] = o.y(); out.p[2] = o.z();
    out.q[0] = q.x(); out.q[1] = q.y(); out.q[2] = q.z(); out.q[3] = q.w();
    return out;
  }

  /** Reads the body: its centre of mass P, rotation R, velocities V and W. */
  #read() {
    const pose = this.#readPose(TMP_POSE);
    this.P[0] = pose.p[0]; this.P[1] = pose.p[1]; this.P[2] = pose.p[2];
    matrix(pose.q, this.R);
    const v = this.body.getLinearVelocity();
    this.V[0] = v.x(); this.V[1] = v.y(); this.V[2] = v.z();
    const w = this.body.getAngularVelocity();
    this.W[0] = w.x(); this.W[1] = w.y(); this.W[2] = w.z();
  }

  /** The model's origin: the centre of mass less the rotated centre-of-mass offset. */
  #origin(out) {
    const { R, P, com } = this;
    for (let i = 0; i < 3; i++) out[i] = P[i] - (R[i * 3] * com[0] + R[i * 3 + 1] * com[1] + R[i * 3 + 2] * com[2]);
    return out;
  }

  // ---- online: a car another browser drives ---------------------------------------------------

  /** Online: the car is driven in another browser (null: driven here again, the AI racers a new
   * host takes over, moving on as it last moved). source (race/net-race.js RemoteCar): { mode,
   * input, slideDir, steering, rpm, throttle, gear, next(h) }. In mode 'sim' the car runs on its
   * physics here as a car driven here does, with the inputs its own browser drives it with
   * (source.input: { throttle, steering }, as that browser's car takes them; slideDir: its power
   * slide's way or 0), and net-race.js corrects it towards that browser's states (correct, moveTo):
   * it bumps and is bumped as any car. In modes 'follow' (a crash, a spin, tests running the race
   * faster) and 'coast' (far away, or past the physics budget of a slow phone) its body is
   * kinematic and placed where source.next(h) says each step: other cars bump into it, it isn't
   * pushed. Its recoveries are its own browser's either way. */
  setRemote(source) {
    this.remote = source;
    if (source) {
      this.hold = null;
      this.remoteMode(source.mode);
    } else this.remoteMode('sim');
  }

  /** Online: a remote car's body moving on its physics ('sim') or kinematic ('follow', 'coast'). */
  remoteMode(mode) {
    const flags = this.body.getCollisionFlags();
    const kinematic = mode !== 'sim';
    if (kinematic === ((flags & KINEMATIC) !== 0)) return;
    this.kinematicAt = null;
    if (kinematic) {
      this.body.setCollisionFlags(flags | KINEMATIC);
      return;
    }
    this.body.setCollisionFlags(flags & ~KINEMATIC);
    this.body.setLinearVelocity(this.world.vector(0, ...this.V));
    this.body.setAngularVelocity(this.world.vector(1, ...this.W));
    this.body.activate();
  }

  /** Online: puts the body (its centre of mass) at p turned q, moving at V and W, now. keepLook:
   * the drawn car stays where it was and fades over to the body (the offset); else it is drawn
   * there at once (put somewhere else). */
  moveTo(p, q, V, W, keepLook) {
    if (keepLook) {
      const c = this.current;
      const dq = normQ(mulQ(q, conjQ(c.q, TMP_Q4), []));
      this.#shift([p[0] - c.p[0], p[1] - c.p[1], p[2] - c.p[2]], dq, V, W);
    } else {
      this.#place(p, q, V, W);
      this.clearOffset();
    }
  }

  /** Online: the correction towards the other browser's state: the body moved by dp and turned by
   * dq about its centre of mass, its V and W changed by dv and dw; the drawn car stays where it
   * was (the offset takes the change, fading out with fadeOffset). */
  correct(dp, dq, dv, dw) {
    this.#velocities(TMP_V3, TMP_W3);
    this.#shift(dp, dq, [TMP_V3[0] + dv[0], TMP_V3[1] + dv[1], TMP_V3[2] + dv[2]],
      [TMP_W3[0] + dw[0], TMP_W3[1] + dw[1], TMP_W3[2] + dw[2]]);
  }

  /** Online: the body carried on `seconds` along its velocities, the drawn car with it (a frame too
   * long for the physics lost that much time here). */
  advance(seconds) {
    this.#velocities(TMP_V3, TMP_W3);
    const dp = [TMP_V3[0] * seconds, TMP_V3[1] * seconds, TMP_V3[2] * seconds];
    const dq = fromRotation([TMP_W3[0] * seconds, TMP_W3[1] * seconds, TMP_W3[2] * seconds], [0, 0, 0, 1]);
    this.#shift(dp, dq, [...TMP_V3], [...TMP_W3], false);
  }

  /** The body moved by dp and turned by dq (the step before with it: the car is drawn between the
   * two), moving at V and W; the offset takes the change, so the drawn car doesn't move (keepLook;
   * else the drawn car moves with it). */
  #shift(dp, dq, V, W, keepLook = true) {
    const before = this.#drawn(TMP_DRAWN);
    const c = this.current;
    const prev = this.previous;
    const p = [c.p[0] + dp[0], c.p[1] + dp[1], c.p[2] + dp[2]];
    const q = normQ(mulQ(dq, c.q, []));
    const pp = [prev.p[0] + dp[0], prev.p[1] + dp[1], prev.p[2] + dp[2]];
    const pq = normQ(mulQ(dq, prev.q, []));
    this.#place(p, q, V, W);
    for (let i = 0; i < 3; i++) prev.p[i] = pp[i];
    for (let i = 0; i < 4; i++) prev.q[i] = pq[i];
    if (keepLook) this.#lookFrom(before);
  }

  /** The drawn car's offset from the body springing back to nothing over about `time` seconds
   * (the game's SmoothCD, a critically damped spring: the drawn car's motion stays smooth, its
   * speed never jumps). */
  fadeOffset(dt, time) {
    const o = this.offset;
    if (!o.on || dt <= 0) return;
    const omega = 2 / Math.max(time, 1e-3);
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const [value, velocity] of [[o.p, o.pv], [o.r, o.rv]]) {
      for (let i = 0; i < 3; i++) {
        const temp = (velocity[i] + omega * value[i]) * dt;
        velocity[i] = (velocity[i] - omega * temp) * exp;
        value[i] = (value[i] + temp) * exp;
      }
    }
    fromRotation(o.r, o.q);
    if (Math.hypot(...o.p) + Math.hypot(...o.pv) * 0.1 < 1e-3 && Math.hypot(...o.r) + Math.hypot(...o.rv) * 0.1 < 1e-4) this.clearOffset();
  }

  clearOffset() {
    const o = this.offset;
    for (let i = 0; i < 3; i++) o.p[i] = o.pv[i] = o.r[i] = o.rv[i] = 0;
    o.q[0] = o.q[1] = o.q[2] = 0; o.q[3] = 1;
    o.on = false;
  }

  /** The body's velocities now (after the last step), into V and W. */
  velocities(V, W) {
    this.#velocities(V, W);
  }

  #velocities(V, W) {
    const v = this.body.getLinearVelocity();
    V[0] = v.x(); V[1] = v.y(); V[2] = v.z();
    const w = this.body.getAngularVelocity();
    W[0] = w.x(); W[1] = w.y(); W[2] = w.z();
  }

  /** The drawn centre of mass and rotation now ({ p, q }, the offset in it). */
  #drawn(out) {
    const c = this.current;
    const o = this.offset;
    for (let i = 0; i < 3; i++) out.p[i] = c.p[i] + (o.on ? o.p[i] : 0);
    if (o.on) mulQ(o.q, c.q, out.q);
    else for (let i = 0; i < 4; i++) out.q[i] = c.q[i];
    return out;
  }

  /** The offset that draws the car where `before` was, the body being where it is now. */
  #lookFrom(before) {
    const o = this.offset;
    const c = this.current;
    for (let i = 0; i < 3; i++) o.p[i] = before.p[i] - c.p[i];
    mulQ(before.q, conjQ(c.q, TMP_Q4), o.q);
    normQ(o.q);
    if (o.q[3] < 0) for (let i = 0; i < 4; i++) o.q[i] = -o.q[i];
    toRotation(o.q, o.r);
    o.on = true;
  }

  /** The body (centre of mass p, rotation q) put there now, moving at V and W, drawn there from now. */
  #place(p, q, V, W) {
    const { Ammo } = this.world;
    const t = (this.placeTransform ??= this.world.keep(new Ammo.btTransform()));
    const r = (this.placeRotation ??= this.world.keep(new Ammo.btQuaternion(0, 0, 0, 1)));
    t.setIdentity();
    t.setOrigin(this.world.vector(0, p[0], p[1], p[2]));
    r.setValue(q[0], q[1], q[2], q[3]);
    t.setRotation(r);
    this.body.setCenterOfMassTransform(t);
    this.body.getMotionState().setWorldTransform(t);
    this.body.setInterpolationWorldTransform(t);
    this.body.setLinearVelocity(this.world.vector(0, ...V));
    this.body.setAngularVelocity(this.world.vector(1, ...W));
    this.#read();
    for (let i = 0; i < 3; i++) this.current.p[i] = this.previous.p[i] = p[i];
    for (let i = 0; i < 4; i++) this.current.q[i] = this.previous.q[i] = q[i];
    if (this.kinematicAt) for (let i = 0; i < 3; i++) this.kinematicAt[i] = p[i];
  }

  /** A remote car's frame: its wheels on the ground; on its physics, its drive, power slide and
   * engine from its own browser's inputs; followed, its wheels turned and spun as it moves. Its
   * engine's rpm and gear (and, followed, throttle) for its sound are its own browser's. */
  #remoteTick(dt) {
    const r = this.remote;
    this.input = r.input;
    this.#read();
    this.#lookAtWheels(dt);
    if (r.mode === 'sim') {
      this.#remoteSlide(dt, r.slideDir ?? 0);
      this.#wheelForces();
      this.airTime = this.contacts === 0 && !this.fluids?.wet ? this.airTime + dt : 0;
      if (this.revving) this.#rev(dt);
      else this.#engine();
    } else this.#remoteWheels();
    if (r.rpm !== undefined) this.rpm = r.rpm;
    if (r.gear !== undefined) this.gear = Math.min(r.gear, this.ratios.length - 1);
    return null;
  }

  /** A remote car's power slide as its own browser has it: started (dir: -1 left, 1 right),
   * kept, or ended. */
  #remoteSlide(dt, dir) {
    if (!dir) {
      if (this.slide) this.#endSlide();
      return;
    }
    if (!this.slide) {
      this.slide = { direction: dir, slip: this.#slipAngle(), time: 0 };
      this.tractionFactor = this.spec.powerSlide.traction;
      this.slideCoeff = this.spec.powerSlide.coeff;
      this.steerFactor = this.spec.powerSlide.steering;
      return;
    }
    this.slide.direction = dir;
    this.slide.slip = this.#slipAngle();
    this.slide.time += dt;
  }

  /** Puts a remote car's body where it is for the next step (Bullet reads a kinematic body's
   * place from its motion state and works out its velocity for the contacts from how far it
   * moved). Put somewhere else (back on the track, swapped), it is moved there without that
   * velocity: it would hit whatever is there at thousands of metres a second. */
  #kinematic(pose) {
    const { Ammo } = this.world;
    const t = (this.kinematicTransform ??= this.world.keep(new Ammo.btTransform()));
    const q = (this.kinematicRotation ??= this.world.keep(new Ammo.btQuaternion(0, 0, 0, 1)));
    t.setIdentity();
    t.setOrigin(this.world.vector(0, pose.p[0], pose.p[1], pose.p[2]));
    q.setValue(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
    t.setRotation(q);
    this.body.getMotionState().setWorldTransform(t);
    const at = (this.kinematicAt ??= [...pose.p]);
    if (pose.jump || Math.hypot(pose.p[0] - at[0], pose.p[1] - at[1], pose.p[2] - at[2]) > TELEPORT) this.body.setInterpolationWorldTransform(t);
    at[0] = pose.p[0]; at[1] = pose.p[1]; at[2] = pose.p[2];
  }

  /** A followed remote car's front wheels steered and every wheel spun as it moves, and its
   * throttle for its sound. */
  #remoteWheels() {
    const r = this.remote;
    const maxSteer = this.spec.maxSteeringAngle * DEG;
    const vf = dot3(this.Y, this.V);
    const fwd = Math.max(-1, Math.min(1, vf));
    for (const w of this.wheels) {
      if (w.front) w.steer = fwd * (r.steering ?? 0) * -maxSteer;
      w.spinRate = -vf / (w.radius * this.wheelScale);
    }
    if (r.throttle !== undefined) this.throttle = r.throttle;
  }

  /** VuCarEngine 0x14005b080: on the grid the engine revs by itself: every 1 to 2 s up to Max RPM
   * at 2 x (Max - Min) a second (throttle 1), then down to Min RPM at (Max - Min) a second
   * (throttle 0, the backfire's moment); no drive, no brake. */
  #rev(dt) {
    const e = this.spec.engine;
    const range = e.maxRPM - e.minRPM;
    const rev = this.rev;
    rev.timer -= dt;
    if (rev.timer <= 0) {
      rev.timer = Math.random() + 1;
      if (rev.target === 0) rev.target = e.minRPM;
      else { rev.target = e.maxRPM; this.throttle = 1; }
    }
    this.drive = 0;
    this.brake = 0;
    if (rev.target <= this.rpm) this.rpm = Math.max(rev.target, this.rpm - range * dt);
    else {
      this.rpm = Math.min(rev.target, this.rpm + 2 * range * dt);
      if (rev.target <= this.rpm) { rev.target = e.minRPM; this.throttle = 0; }
    }
  }

  /** Adds I_world a to the torque (a: an angular acceleration, world axes). */
  #addInertiaTimes(a) {
    const { R, inertia } = this;
    for (let j = 0; j < 3; j++) {
      const local = (R[j] * a[0] + R[3 + j] * a[1] + R[6 + j] * a[2]) * inertia[j];
      this.T[0] += R[j] * local; this.T[1] += R[3 + j] * local; this.T[2] += R[6 + j] * local;
    }
  }

  /** VuCarChassis (0x140056800): drag, stability, steering and, in the air, levelling and air
   * control. A crashed or spun car only has its drag. */
  #chassis(h) {
    const c = this.spec.chassis;
    const { V, W, R } = this;
    const X = [R[0], R[3], R[6]]; const Y = [R[1], R[4], R[7]]; const Z = [R[2], R[5], R[8]];
    // drag (0x140057550): v^2 x Drag Coeff against the velocity, times the share of wheels down
    const v2 = dot3(V, V);
    if (v2 > EPSILON) {
      const k = -(v2 * c.drag * this.contacts * 0.25) / Math.sqrt(v2);
      this.F[0] += V[0] * k; this.F[1] += V[1] * k; this.F[2] += V[2] * k;
    }
    if (this.crashed || this.yawLock) return;
    if (this.fluids?.flipping) return;          // upside down in the water: the water rolls it back
    // stability (0x140057dc0): each axis' turning damped by its own rate
    const wx = dot3(X, W); const wy = dot3(Y, W); const wz = dot3(Z, W);
    const [sx, sy, sz] = c.stability;
    this.#addInertiaTimes([
      -(sx * wx * X[0] + sy * wy * Y[0] + sz * wz * Z[0]),
      -(sx * wx * X[1] + sy * wy * Y[1] + sz * wz * Z[1]),
      -(sx * wx * X[2] + sy * wy * Y[2] + sz * wz * Z[2]),
    ]);
    // steering (0x1400588e0): the rate the car turns about its up axis is set outright; the
    // steering error (oily tyres, ice, dancing) scales it on the ground and adds a wobble
    let rate;
    if (this.contacts) {
      const mph = Math.sqrt(v2) * 2.2369363;
      const f = Math.min(1, Math.max(0, (mph - c.slowSteeringBoatSpeed) / (c.fastSteeringBoatSpeed - c.slowSteeringBoatSpeed)));
      rate = (1 - f) * this.slowSteering + f * this.fastSteering;
    } else rate = this.airSteering;
    rate *= DEG * this.steerFactor;
    const s = this.steering;
    let u = -s * Math.abs(s);
    const e = this.steerError;
    if (e.count) {
      if (this.contacts) {
        rate *= e.factor;
        u += Math.sin((e.phase * 2 * Math.PI) / e.interval) * e.amount;
      }
      e.phase += h;
    }
    const yaw = u * rate;
    for (let i = 0; i < 3; i++) W[i] = X[i] * wx + Y[i] * wy + Z[i] * yaw;
    // in the air (0x140058380)
    if (this.airTime > 0) {
      const k = Math.min(this.airTime * 4, 1);
      // spring the car level, damped by its turning: towards its heading laid flat (0x14024eee0
      // makes the target from the forward axis and the world's up: right = forward x up, forward
      // = up x right, up = the world's), so the nose comes level as well as the roll; the
      // rotation from the car to it (0x140054400, 0x140291700) as a world vector, angle x axis
      const turn = levelTurn(X, Y, Z);
      this.#addInertiaTimes([0, 1, 2].map((i) => (turn[i] * c.airborneSpring - W[i] * c.airborneDamping) * k));
      // air control: the path along the ground turned towards where the car points
      const rx = V[1]; const ry = -V[0];
      const r2 = rx * rx + ry * ry;
      if (r2 > EPSILON) {
        const r = Math.sqrt(r2);
        const m = ((Y[0] * rx + Y[1] * ry) * c.airborneControl * this.mass) / r;
        this.F[0] += rx * m; this.F[1] += ry * m;
      }
    }
  }

  /** VuCarSuspension (0x1400613a0): the wheels' springs, dampers and tyres, then the path pulled
   * round to where the car points and the roll-over guard. */
  #suspension(h) {
    const su = this.spec.suspension;
    const { R, P, V, W } = this;
    const O = this.#origin(TMP_O);
    const zx = R[2]; const zy = R[5]; const zz = R[8];
    const quarterWeight = -this.world.gravity[2] * this.mass * 0.25;
    const traction = this.spec.stats.traction * this.tractionFactor;
    let contacts = 0;
    let allHit = true;
    let mask = 0;
    let nx = 0; let ny = 0; let nz = 0;
    this.wheels.forEach((w, i) => {
      w.sliding = false; w.spinning = false; w.locked = false;
      const radius = w.radius * this.wheelScale;
      const [hx, hy, hz] = hubWorld(O, R, w.hub, TMP_H);
      const length = w.upper - w.lower + radius + RAY_EXTRA;
      const sx = hx + zx * w.upper; const sy = hy + zy * w.upper; const sz = hz + zz * w.upper;
      const hit = this.world.raycast(sx, sy, sz, -zx, -zy, -zz, length);
      if (!hit) { allHit = false; return; }
      if (hit.t >= length - RAY_EXTRA) return;
      contacts++;
      mask |= 1 << i;
      const n = hit.normal;
      nx += n[0]; ny += n[1]; nz += n[2];
      const f = hit.t / length;
      // the contact, and how far the hub sits above its rest (compression +)
      const cx = sx - zx * hit.t; const cy = sy - zy * hit.t; const cz = sz - zz * hit.t;
      const disp = (w.lower - radius - RAY_EXTRA) * f + (1 - f) * w.upper + radius;
      // the contact's velocity (the track stands still)
      const rx = cx - P[0]; const ry = cy - P[1]; const rz = cz - P[2];
      const vx = V[0] + W[1] * rz - W[2] * ry;
      const vy = V[1] + W[2] * rx - W[0] * rz;
      const vz = V[2] + W[0] * ry - W[1] * rx;
      // the tyre's sideways direction: the car's X along the ground; forward: n x side
      const xd = R[0] * n[0] + R[3] * n[1] + R[6] * n[2];
      let ax = R[0] - n[0] * xd; let ay = R[3] - n[1] * xd; let az = R[6] - n[2] * xd;
      const al = Math.hypot(ax, ay, az) || 1;
      ax /= al; ay /= al; az /= al;
      const fx = n[1] * az - n[2] * ay; const fy = n[2] * ax - n[0] * az; const fz = n[0] * ay - n[1] * ax;
      // the ground's grip, or the surface an effect puts under the tyres (oil, ice)
      const grip = (this.surfaceGrip ?? hit.grip) * traction * this.tractionScale;
      // spring (Upper when compressed, Lower when stretched), damper and the quarter weight
      const spring = (disp < 0 ? su.lowerSpring : su.upperSpring) * this.springFactor;
      const damp = Math.max(0, -(vx * n[0] + vy * n[1] + vz * n[2]) * su.damping * this.dampingFactor);
      const push = Math.max(0, damp + spring * disp + quarterWeight) * h;
      let jx = n[0] * push; let jy = n[1] * push; let jz = n[2] * push;
      // sideways: Bullet's resolveSingleBilateral, a fifth of the sliding stopped each step
      const side = this.#bilateral(rx, ry, rz, ax, ay, az, vx * ax + vy * ay + vz * az);
      let lx = ax * side; let ly = ay * side; let lz = az * side;
      // along: the drive, and the brake against the way the wheel rolls
      const vf = vx * fx + vy * fy + vz * fz;
      const along = (vf >= 0 ? -w.brake : w.brake) + w.drive;
      let gx = fx * along * h; let gy = fy * along * h; let gz = fz * along * h;
      // the tyre's grip
      const maxSide = grip * w.lat * quarterWeight * h;
      const sideLength2 = lx * lx + ly * ly + lz * lz;
      if (maxSide * maxSide < sideLength2) {
        const k = maxSide / Math.sqrt(sideLength2);
        lx *= k; ly *= k; lz *= k;
        w.sliding = true;
      }
      const maxAlong = grip * w.long * quarterWeight * h;
      const alongLength2 = gx * gx + gy * gy + gz * gz;
      if (maxAlong * maxAlong < alongLength2) {
        const k = maxAlong / Math.sqrt(alongLength2);
        gx *= k; gy *= k; gz *= k;
        if (along <= 0) w.locked = true;
        else w.spinning = true;
      }
      // pushed at the contact, raised towards the centre of mass by the Wheelie Resistance
      // (spring and drive) and the Rollover Resistance (sideways)
      const height = (P[0] - cx) * zx + (P[1] - cy) * zy + (P[2] - cz) * zz;
      const hw = height * su.wheelie;
      this.#impulse(jx + gx, jy + gy, jz + gz, rx + zx * hw, ry + zy * hw, rz + zz * hw);
      const hr = height * su.rollover;
      this.#impulse(lx, ly, lz, rx + zx * hr, ry + zy * hr, rz + zz * hr);
      w.spinRate = -vf / radius;
    });

    if (contacts) {
      // the path along the ground pulled round to where the car points (the suspension's and,
      // in a power slide, the car's Power Slide Coeff)
      const n = this.normal;
      const vn = dot3(n, V);
      const tx = V[0] - n[0] * vn; const ty = V[1] - n[1] * vn; const tz = V[2] - n[2] * vn;
      const yn = R[1] * n[0] + R[4] * n[1] + R[7] * n[2];
      const yx = R[1] - n[0] * yn; const yy = R[4] - n[1] * yn; const yz = R[7] - n[2] * yn;
      const cx = ty * n[2] - tz * n[1]; const cy = tz * n[0] - tx * n[2]; const cz = tx * n[1] - ty * n[0];
      const c2 = cx * cx + cy * cy + cz * cz;
      if (c2 > EPSILON) {
        const k = ((cx * yx + cy * yy + cz * yz) * (this.slideCoeff + su.powerSlide) * h) / Math.sqrt(c2);
        V[0] += cx * k; V[1] += cy * k; V[2] += cz * k;
      }
    }
    // on one side's wheels, tipped past 45 degrees: stop it rolling (or pitching) further over
    const nl = Math.hypot(nx, ny, nz);
    const up = nl <= EPSILON ? zz : (zx * nx + zy * ny + zz * nz) / nl;
    if (allHit && (contacts === 1 || contacts === 2) && up < 0.707) {
      const limit = (Math.max(0, up) / 0.707) * Math.PI;
      let wx = R[0] * W[0] + R[3] * W[1] + R[6] * W[2];
      let wy = R[1] * W[0] + R[4] * W[1] + R[7] * W[2];
      const wz = R[2] * W[0] + R[5] * W[1] + R[8] * W[2];
      if (!(mask & 3) && -limit <= wx) wx = -limit;
      if (!(mask & 12) && wx <= limit) wx = limit;
      if (!(mask & 5) && -limit <= wy) wy = -limit;
      if (!(mask & 10) && wy <= limit) wy = limit;
      for (let i = 0; i < 3; i++) W[i] = R[i * 3] * wx + R[i * 3 + 1] * wy + R[i * 3 + 2] * wz;
    }
  }

  /** Bullet's resolveSingleBilateral against the (still) track: the impulse along `axis` that
   * takes away a fifth of the contact's speed that way. */
  #bilateral(rx, ry, rz, ax, ay, az, speed) {
    // (r x axis) in the car's axes, weighted by the inverse inertia
    const cx = ry * az - rz * ay; const cy = rz * ax - rx * az; const cz = rx * ay - ry * ax;
    const { R, invInertia } = this;
    let angular = 0;
    for (let j = 0; j < 3; j++) {
      const l = R[j] * cx + R[3 + j] * cy + R[6 + j] * cz;
      angular += l * l * invInertia[j];
    }
    return (-0.2 * speed) / (this.invMass + angular);
  }

  /** Bullet's applyImpulse: the impulse at r from the centre of mass changes V and W. */
  #impulse(jx, jy, jz, rx, ry, rz) {
    const { V, W, R, invInertia } = this;
    V[0] += jx * this.invMass; V[1] += jy * this.invMass; V[2] += jz * this.invMass;
    const tx = ry * jz - rz * jy; const ty = rz * jx - rx * jz; const tz = rx * jy - ry * jx;
    for (let j = 0; j < 3; j++) {
      const l = (R[j] * tx + R[3 + j] * ty + R[6 + j] * tz) * invInertia[j];
      W[0] += R[j] * l; W[1] += R[3 + j] * l; W[2] += R[6 + j] * l;
    }
  }

  /** VuCarEntity (0x14002d4f0): held on its spot along the ground before the start. */
  #holdStill() {
    const k = this.mass * 10;
    this.F[0] += (this.hold[0] - this.P[0]) * k - k * this.V[0];
    this.F[1] += (this.hold[1] - this.P[1]) * k - k * this.V[1];
    for (const w of this.wheels) w.spinRate = 0;
  }

  /** Keeps the car where it is (its centre of mass), or lets it go (null). */
  holdHere(on) {
    this.hold = on ? [this.P[0], this.P[1]] : null;
  }

  /** The tornado's and the wrestler's spin (the game locks the car to the world with a 6-dof
   * constraint whose angle it turns): the car's rotation set to where it started turned `angle`
   * about its own up axis, turning at `rate`; it moves freely. */
  #lockYaw() {
    const { Ammo } = this.world;
    const { q, angle, rate } = this.yawLock;
    const s = Math.sin(angle / 2); const c = Math.cos(angle / 2);
    const r = [q[0] * c + q[1] * s, q[1] * c - q[0] * s, q[2] * c + q[3] * s, q[3] * c - q[2] * s];   // q x (0, 0, s, c)
    this.lockTransform ??= this.world.keep(new Ammo.btTransform());
    this.lockRotation ??= this.world.keep(new Ammo.btQuaternion(0, 0, 0, 1));
    const t = this.lockTransform;
    t.setIdentity();
    t.setOrigin(this.world.vector(0, ...this.P));
    this.lockRotation.setValue(r[0], r[1], r[2], r[3]);
    t.setRotation(this.lockRotation);
    this.body.setCenterOfMassTransform(t);
    matrix(r, this.R);
    const z = matrix(q, TMP_R).filter((_, i) => i % 3 === 2);           // the up axis it started with
    for (let i = 0; i < 3; i++) this.W[i] = z[i] * rate;
  }
}

// ---- small maths ------------------------------------------------------------------------------

const TMP_O = [0, 0, 0];
const TMP_POSE = { p: [0, 0, 0], q: [0, 0, 0, 1] };
const TMP_DRAWN = { p: [0, 0, 0], q: [0, 0, 0, 1] };
const TMP_V3 = [0, 0, 0];
const TMP_W3 = [0, 0, 0];
const TMP_Q4 = [0, 0, 0, 1];

const TMP_H = [0, 0, 0];
const TMP_R = [];

function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

/** Quaternions [x, y, z, w]: a b (b turned, then a), the inverse of a unit one, unit length. */
function mulQ(a, b, out) {
  const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1];
  const y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0];
  const z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3];
  const w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2];
  out[0] = x; out[1] = y; out[2] = z; out[3] = w;
  return out;
}
function conjQ(q, out) { out[0] = -q[0]; out[1] = -q[1]; out[2] = -q[2]; out[3] = q[3]; return out; }
/** A unit quaternion (w >= 0) as a rotation vector (axis times angle), and back. */
function toRotation(q, out) {
  const s = Math.hypot(q[0], q[1], q[2]);
  const k = s < 1e-9 ? 2 : (2 * Math.atan2(s, q[3])) / s;
  out[0] = q[0] * k; out[1] = q[1] * k; out[2] = q[2] * k;
  return out;
}
function fromRotation(r, out) {
  const a = Math.hypot(r[0], r[1], r[2]);
  const k = a < 1e-9 ? 0.5 : Math.sin(a / 2) / a;
  out[0] = r[0] * k; out[1] = r[1] * k; out[2] = r[2] * k; out[3] = Math.cos(a / 2);
  return out;
}
function normQ(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  for (let i = 0; i < 4; i++) q[i] /= l;
  return q;
}
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale3(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }

/** The rotation (world axes, angle x axis) that turns a car with axes X, Y, Z (right, forward,
 * up) to its in-air target (0x14024eee0): the same heading, flat. Pointing straight up or down,
 * the target is the world's own axes, as the game's. */
function levelTurn(X, Y, Z) {
  let xt = [Y[1], -Y[0], 0];                                   // forward x up
  const l = Math.hypot(xt[0], xt[1]);
  let yt;
  if (l > 1e-6) {
    xt = [xt[0] / l, xt[1] / l, 0];
    yt = [-xt[1], xt[0], 0];                                   // up x right
  } else {
    xt = [1, 0, 0]; yt = [0, 1, 0];
  }
  // M = xt X^T + yt Y^T + up Z^T takes the car's axes to the target's
  const m = (r, c) => xt[r] * X[c] + yt[r] * Y[c] + (r === 2 ? Z[c] : 0);
  const cos = Math.max(-1, Math.min(1, (m(0, 0) + m(1, 1) + m(2, 2) - 1) / 2));
  const angle = Math.acos(cos);
  const v = [m(2, 1) - m(1, 2), m(0, 2) - m(2, 0), m(1, 0) - m(0, 1)];   // 2 sin(angle) x axis
  const s = Math.hypot(...v);
  if (s > 1e-6) return scale3(v, angle / s);
  if (cos > 0) return [0, 0, 0];                               // level already
  // upside down, half a turn from level: about the axis M leaves where it is
  const d = [m(0, 0), m(1, 1), m(2, 2)];
  const i = d.indexOf(Math.max(...d));
  const axis = [0, 1, 2].map((j) => (j === i ? Math.sqrt(Math.max(0, (d[i] + 1) / 2)) : (m(i, j) + m(j, i)) / 4 / Math.sqrt(Math.max(1e-9, (d[i] + 1) / 2))));
  return scale3(axis, Math.PI / Math.hypot(...axis));
}

/** A hub's world position: the model origin plus the rotated hub. */
function hubWorld(O, R, hub, out) {
  for (let i = 0; i < 3; i++) out[i] = O[i] + R[i * 3] * hub[0] + R[i * 3 + 1] * hub[1] + R[i * 3 + 2] * hub[2];
  return out;
}

/** Row-major 3x3 rotation of a quaternion [x, y, z, w]: its columns are the local axes. */
export function matrix(q, out) {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
  out[6] = 2 * (x * z - y * w); out[7] = 2 * (y * z + x * w); out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

function slerp(a, b, t, out) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  let ka; let kb;
  if (d > 0.9995) { ka = 1 - t; kb = t * s; }
  else {
    const th = Math.acos(d);
    const sin = Math.sin(th);
    ka = Math.sin((1 - t) * th) / sin;
    kb = (Math.sin(t * th) / sin) * s;
  }
  for (let i = 0; i < 4; i++) out[i] = a[i] * ka + b[i] * kb;
  const l = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
  for (let i = 0; i < 4; i++) out[i] /= l;
  return out;
}
