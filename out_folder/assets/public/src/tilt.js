// Tilt steering, as the game's human driver reads the accelerometer on a phone (VuHumanDriver
// 0x140044450, control method Tilt):
//   x = the pull of gravity along the screen's horizontal axis, in g (VuAccel x),
//   extent = lerp(30, 10, SteeringSensitivity) degrees (ConstantDB HumanDriver
//            AccelerometerSteeringExtents [30, 10]; the setting 0.5 by default: 20 degrees),
//   steering = clamp(asin(x) / extent, -1, 1)   (not smoothed: the Steering axis's SmoothTime is
//            the other devices'),
//   the camera leans by asin(x) clamped to +-extent (eased by AccelerometerCameraDamping 5).
// x is the raw share of gravity, so a phone held leaning back needs a little more lean for the
// same steering, as in the game.
//
// In the browser the lean comes from DeviceOrientation (beta, gamma: the device's "up" in its own
// axes) or, when that gives nothing, from DeviceMotion's accelerationIncludingGravity; it is
// turned into the screen's axes by the screen's orientation angle, so landscape either way round
// (and portrait) steers the same. Neither needs a permission on Android (Chrome over HTTPS, the
// Android WebView); iOS asks once (requestPermission, from a tap).
//
// This remake's addition (the game has none): zero() takes the lean the phone is held at as
// straight ahead, up to 15 degrees either way (GUESS), and is called as the race starts.
const DEG = Math.PI / 180;
const EXTENTS = [30, 10];          // ConstantDB HumanDriver AccelerometerSteeringExtents
const MAX_ZERO = 15 * DEG;         // GUESS: a bigger lean at the start is taken as meant
const NO_SENSOR_AFTER = 2500;      // ms without a reading: this device has no tilt

class Tilt {
  constructor() {
    this.x = null;                 // the pull of gravity along the screen's horizontal axis, or null
    this.zeroAngle = 0;
    this.available = null;         // null: not known yet; then true or false
    this.started = false;
    this.fromOrientation = false;
    this.onOrientation = (e) => {
      if (e.beta === null || e.gamma === null || e.beta === undefined || e.gamma === undefined) return;
      this.fromOrientation = true;
      const b = e.beta * DEG;
      const g = e.gamma * DEG;
      // "up" in the device's axes (x right, y to its top, z out of the screen), from the W3C
      // Z-X'-Y'' angles: the third row of Rz(alpha) Rx(beta) Ry(gamma)
      this.#up(-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g));
    };
    this.onMotion = (e) => {
      if (this.fromOrientation) return;
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const length = Math.hypot(a.x, a.y, a.z);
      if (length < 1) return;                         // falling, or no reading
      this.#up(a.x / length, a.y / length, a.z / length);   // Android: reads +g along "up" at rest
    };
  }

  /** Starts listening (once). */
  start() {
    if (this.started) return this;
    this.started = true;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window || 'DeviceMotionEvent' in window)) {
      this.available = false;
      return this;
    }
    addEventListener('deviceorientation', this.onOrientation);
    addEventListener('devicemotion', this.onMotion);
    setTimeout(() => { this.available ??= false; }, NO_SENSOR_AFTER);
    return this;
  }

  /** iOS asks before giving the sensors (from a tap); Android and desktops don't. */
  askPermission() {
    for (const type of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) {
      try { type?.requestPermission?.().catch(() => {}); } catch { /* not this browser */ }
    }
  }

  /** The lean now (radians, + clockwise: right), from straight ahead; null without a reading. */
  get angle() {
    return this.x === null ? null : Math.asin(this.x) - this.zeroAngle;
  }

  /** Steering -1..1 for the setting SteeringSensitivity (0..1); 0 without a reading. */
  steering(sensitivity) {
    const angle = this.angle;
    if (angle === null) return 0;
    return Math.max(-1, Math.min(1, angle / this.extent(sensitivity)));
  }

  /** The lean for full lock, radians. */
  extent(sensitivity) {
    return ((1 - sensitivity) * EXTENTS[0] + sensitivity * EXTENTS[1]) * DEG;
  }

  /** The camera's lean in the game: the device's, clamped to the extent (radians). */
  cameraAngle(sensitivity) {
    const angle = this.angle;
    if (angle === null) return 0;
    const extent = this.extent(sensitivity);
    return Math.max(-extent, Math.min(extent, angle));
  }

  /** The lean now becomes straight ahead (up to MAX_ZERO). */
  zero() {
    this.zeroAngle = this.x === null ? 0 : Math.max(-MAX_ZERO, Math.min(MAX_ZERO, Math.asin(this.x)));
  }

  #up(ux, uy, uz) {
    // the screen's horizontal axis in the device's axes: the device turned by the screen's angle
    // (90: landscape with the device turned anticlockwise, its top to the left; 270: clockwise)
    const turn = screenAngle() * DEG;
    const across = ux * Math.cos(turn) - uy * Math.sin(turn);     // "up" along the screen's right
    this.x = Math.max(-1, Math.min(1, -across));                   // gravity's pull along it
    if (!Number.isFinite(this.x)) this.x = null;
    else this.available = true;
    void uz;
  }
}

function screenAngle() {
  const angle = screen.orientation?.angle ?? window.orientation ?? 0;
  return ((Number(angle) % 360) + 360) % 360;
}

/** The one tilt reader. */
export const tilt = new Tilt();
