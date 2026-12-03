// The game's chase camera behind the player's car (VuCarCamera, from the exe), with the car's
// CarDB Camera values (physics.json):
// - It looks at a point on the car (Target Local Offset) raised by Target World Z Offset.
// - It hangs Ideal Distance from that point, Ideal Pitch below the horizontal, on the side where it
//   already was: a camera on a string, so it swings round behind the car as the car turns rather
//   than turning with it.
// - It falls back along the car's velocity (averaged over ten frames, then eased) by Lag Distance at
//   the car's top speed (twice that up and down).
// - A wall between the car and the camera pulls the camera in front of it, and walls just to either
//   side push it away.
// - With Camera Tilt on (the Controls settings), it leans into the steering: up to 10 degrees of
//   the stick (HumanDriver GamePadCameraTilt), eased at 5 per second, times a quarter turn.
// - A shake (an explosion near, an earthquake, a crate broken; VuCarCamera 0x14003ab80) bobs it up
//   and down: magnitude x sin(time left x frequency x 2 pi), faded out over its last FalloffTime.
//   A new shake takes over one no stronger and of no higher priority.
// - While the player's driver is thrown out (a crash, 0x14003a7d0) it follows the driver instead:
//   3 m away, 20 degrees above, keeping its bearing, falling back along the driver's velocity.
// Everything is worked out in the game's axes (X right, Y forward, Z up), then handed to three.js.
import * as THREE from 'three';
import { get as setting } from '../control-settings.js';

const SAMPLES = 10;                  // frames of velocity averaged
// the crash camera (DriverDB Default Ragdoll camera, VuCarCamera 0x14003a7d0): its Ideal Distance,
// Ideal Pitch, Lag Distance and Target World Z Offset
const CRASH = { distance: 3, pitch: -20, lag: 2, zOffset: 1 };
const TILT = 10 * (Math.PI / 180);   // ConstantDB HumanDriver GamePadCameraTilt
const TILT_EASE = 5;                 // ConstantDB HumanDriver AccelerometerCameraDamping
const MPH = 0.44704;

export class ChaseCamera {
  /** camera: the three.js camera; spec: physics.json's car (its camera and engine). */
  constructor(camera, spec) {
    this.camera = camera;
    this.spec = spec;
    this.reset();
  }

  /** Next frame the camera starts again straight behind the car (after a recovery, at the start). */
  reset() {
    this.first = true;
    this.samples = [];
    this.velocity = [0, 0, 0];
    this.ideal = [0, 0, 0];
    this.tilt = 0;
    this.shakeTime = 0;
  }

  /** Starts a shake { magnitude, frequency, falloff, priority, time }, or ends it (null). */
  shake(s) {
    if (!s) {
      this.shakeTime = 0;
      return;
    }
    if (this.shakeTime > 0 && !(this.shaking.magnitude <= s.magnitude && this.shaking.priority <= s.priority)) return;
    this.shaking = s;
    this.shakeTime = s.time;
  }

  /** The shake now, moving eye and target (game axes), then its time runs on. */
  #shake(dt, eye, target) {
    if (!(this.shakeTime > 0)) return;
    const s = this.shaking;
    let o = s.magnitude * Math.sin(this.shakeTime * s.frequency * 2 * Math.PI);
    if (this.shakeTime < s.falloff) o *= this.shakeTime / s.falloff;
    const look = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const l = Math.hypot(...look) || 1;
    eye[2] += o / 2;
    for (let i = 0; i < 3; i++) target[i] = eye[i] + look[i] / l;
    target[2] -= o / 2;
    this.shakeTime -= dt;
  }

  /** The crash camera (0x14003a7d0): following the driver's body (`target`, velocity `v`, game axes). */
  follow(dt, target, v, raycast) {
    const c = CRASH;
    const aim = [target[0], target[1], target[2] + c.zOffset];
    const bearing = this.first ? 0 : Math.atan2(this.eye[1] - aim[1], this.eye[0] - aim[0]);
    const polar = c.pitch * (Math.PI / 180) + Math.PI / 2;
    const ease = this.first ? 1 : Math.min(dt * 4, 1);
    for (let i = 0; i < 3; i++) this.velocity[i] += (v[i] - this.velocity[i]) * ease;
    const lag = -c.lag / (this.spec.engine.maxSpeed * MPH);
    const eye = [
      aim[0] + Math.cos(bearing) * c.distance * Math.sin(polar) + lag * this.velocity[0],
      aim[1] + Math.sin(bearing) * c.distance * Math.sin(polar) + lag * this.velocity[1],
      aim[2] + Math.cos(polar) * c.distance + lag * this.velocity[2],
    ];
    // at least 1 m above the ground under it (looked for from the target's height, so a roof or an
    // arch overhead doesn't count)
    const top = Math.max(aim[2], eye[2]);
    const ground = raycast(eye[0], eye[1], top, 0, 0, -1, 100);
    if (ground) eye[2] = Math.max(eye[2], top - ground.t + 1);
    this.eye = eye;
    this.first = false;
    this.#shake(dt, eye, aim);
    this.#apply(eye, aim, 0);
  }

  /** pose: the car's model origin and rotation (game axes) as drawn; car: its CarPhysics;
   * steering: the player's steering now; raycast: the world's. */
  update(dt, pose, car, steering, raycast, finished) {
    const c = this.spec.camera;
    const R = MATRIX;
    matrixOf(pose.q, R);
    // the velocity, averaged over the last frames
    this.samples.push([...car.V]);
    if (this.samples.length > SAMPLES) this.samples.shift();
    const average = [0, 1, 2].map((i) => this.samples.reduce((sum, v) => sum + v[i], 0) / this.samples.length);
    // what it looks at
    const o = c.targetLocalOffset;
    const target = [0, 1, 2].map((i) => pose.p[i] + R[i * 3] * o[0] + R[i * 3 + 1] * o[1] + R[i * 3 + 2] * o[2]);
    target[2] += c.targetWorldZOffset;
    // where it would be: at the ideal distance and pitch, on the side it was on
    const yaw = this.first
      ? Math.atan2(R[3], R[0]) - Math.PI / 2
      : Math.atan2(this.ideal[1] - target[1], this.ideal[0] - target[0]);
    const polar = c.idealPitch * (Math.PI / 180) + Math.PI / 2;
    const d = c.idealDistance;
    this.ideal = [
      target[0] + Math.cos(yaw) * d * Math.sin(polar),
      target[1] + Math.sin(yaw) * d * Math.sin(polar),
      target[2] + Math.cos(polar) * d,
    ];
    // falling back along the velocity
    const ease = this.first ? 1 : Math.min(dt * 4, 1);
    for (let i = 0; i < 3; i++) this.velocity[i] += (average[i] - this.velocity[i]) * ease;
    const lag = -c.lagDistance / (this.spec.engine.maxSpeed * MPH);
    const eye = [
      this.ideal[0] + lag * this.velocity[0],
      this.ideal[1] + lag * this.velocity[1],
      this.ideal[2] + 2 * lag * this.velocity[2],
    ];
    this.#keepOutOfWalls(eye, target, raycast);
    this.eye = eye;
    this.#shake(dt, eye, target);
    // leaning with the steering
    const tilted = setting('cameraTilt') && !finished;
    const k = tilted ? Math.min(dt * TILT_EASE, 1) : dt;
    this.tilt = (1 - k) * this.tilt + (tilted ? k * TILT * steering : 0);
    this.first = false;
    this.#apply(eye, target, this.tilt * (Math.PI / 2));
  }

  /** VuCarCamera (0x14003adb0): a ray from the target to a metre past the camera; a wall facing the
   * target puts the camera a metre in front of it. Then a metre to either side: a wall there
   * pushes the camera away. */
  #keepOutOfWalls(eye, target, raycast) {
    const dx = target[0] - eye[0]; const dy = target[1] - eye[1]; const dz = target[2] - eye[2];
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return;
    const nx = dx / length; const ny = dy / length; const nz = dz / length;
    const reach = length + 1;
    const hit = raycast(target[0], target[1], target[2], -nx, -ny, -nz, reach);
    if (hit) {
      const t = hit.t;
      eye[0] = target[0] - nx * t + nx; eye[1] = target[1] - ny * t + ny; eye[2] = target[2] - nz * t + nz;
    }
    const sl = Math.hypot(dy, dx);
    if (sl < 1e-6) return;
    const sx = dy / sl; const sy = -dx / sl;             // (d x up), level
    for (const s of [1, -1]) {
      const side = raycast(eye[0], eye[1], eye[2], sx * s, sy * s, 0, 1);
      if (side) {
        const push = 1 - side.t;
        eye[0] -= sx * s * push; eye[1] -= sy * s * push;
      }
    }
  }

  /** The three.js camera at `eye` looking at `target` (game axes), rolled by `roll` about its view. */
  #apply(eye, target, roll) {
    const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const fl = Math.hypot(...f) || 1;
    for (let i = 0; i < 3; i++) f[i] /= fl;
    // VuMatrix fromForwardUp: X = forward x up, Y = forward, Z = X x forward
    let x = [f[1], -f[0], 0];
    const xl = Math.hypot(...x) || 1;
    x = x.map((v) => v / xl);
    let z = [x[1] * f[2] - x[2] * f[1], x[2] * f[0] - x[0] * f[2], x[0] * f[1] - x[1] * f[0]];
    // the roll about the view (0x140039410): X' = cos X - sin Z, Z' = sin X + cos Z
    const cr = Math.cos(roll); const sr = Math.sin(roll);
    const x2 = x.map((v, i) => cr * v - sr * z[i]);
    z = x.map((v, i) => sr * v + cr * z[i]);
    x = x2;
    // to the scene's axes ((x, y, z) -> (-x, z, y)); a three.js camera looks down its -Z
    RIGHT.set(-x[0], x[2], x[1]);
    UP.set(-z[0], z[2], z[1]);
    BACK.set(f[0], -f[2], -f[1]);
    BASIS.makeBasis(RIGHT, UP, BACK);
    this.camera.position.set(-eye[0], eye[2], eye[1]);
    this.camera.quaternion.setFromRotationMatrix(BASIS);
  }
}

function matrixOf(q, out) {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
  out[6] = 2 * (x * z - y * w); out[7] = 2 * (y * z + x * w); out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

const MATRIX = [];
const RIGHT = new THREE.Vector3();
const UP = new THREE.Vector3();
const BACK = new THREE.Vector3();
const BASIS = new THREE.Matrix4();
