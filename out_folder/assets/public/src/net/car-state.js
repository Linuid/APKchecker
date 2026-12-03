// The cars' states as the race sends them on the fast lane (net.sendFast, src/net/client.js): one
// packet a tick from each browser with all the cars it drives (its player's, and on the host's the
// AI racers), packed small. The receiver drives its copy of each car with the inputs and corrects
// it towards the states (race/net-race.js).
//
// A packet (little-endian), version 1:
//   u8  version (1)
//   u16 seq               the sender's packet count (lost and late packets show as gaps)
//   u32 time              server ms of the cars' poses, the low 32 bits (the receiver takes the
//                         nearest full time to its own clock)
//   u8  count             cars, then for each (42 bytes):
//     u8  slot            its place in the race's grid (the server's race.grid order)
//     u8  flags           CRASHED HIDDEN GHOST BOOST SLIDE SLIDE_LEFT SPIN BRAKE (below)
//     u8  k               how many times it was put somewhere else (put back, swapped), low 8 bits
//     u8  wheels          the tyres sliding (bits 0-3), the gear (bits 4-7)
//     f32 x3              its centre of mass (m, the game's axes)
//     u8  + i16 x3        its rotation (a quaternion, turned round so its largest component is
//                         positive: the same rotation): that component's index, then the other
//                         three in order times 32767 x sqrt 2 ("smallest three")
//     i16 x3              velocity, cm/s
//     i16 x3              angular velocity, mrad/s
//     i8  steering        -127..127 = -1..1 as it steers (after the confusion and the crash)
//     i8  throttle        -127..127 = -1..1 (brake below 0) as it drives (after the finish's brake)
//     u8  rpm             the engine's rpm / 50 (its sound)
//     f32 s               its distance along the track (m)
// About 260 bytes for six cars; 30 a second.
export const VERSION = 1;
export const HEADER = 8;
export const CAR = 42;
export const MAX_CARS = Math.floor((1200 - HEADER) / CAR);

// what a state's flags say about a car
export const CRASHED = 1;           // thrown by a hit
export const HIDDEN = 2;            // blinking after being put back (drawn every other tenth of a second)
export const GHOST = 4;             // passing through the other cars (put back, the Skeleton's ghost)
export const BOOST = 8;             // boosting (its backfires burn, its engine pulls harder)
export const SLIDE = 16;            // power sliding (its sparks at the wheels)
export const SLIDE_LEFT = 32;       // the slide's way (with SLIDE): to the left
export const SPIN = 64;             // spun on the spot (the tornado, the wrestler)
export const BRAKE = 128;           // past the line, braking to a stop

const Q = 32767 * Math.SQRT2;

/** cars: [{ slot, flags, k, slip, gear, p, q, v, w, steering, throttle, rpm, s }] -> an ArrayBuffer. */
export function encode(seq, time, cars) {
  const n = Math.min(cars.length, MAX_CARS);
  const buffer = new ArrayBuffer(HEADER + n * CAR);
  const d = new DataView(buffer);
  d.setUint8(0, VERSION);
  d.setUint16(1, seq & 0xffff, true);
  d.setUint32(3, Math.round(time) >>> 0, true);
  d.setUint8(7, n);
  let o = HEADER;
  for (let i = 0; i < n; i++) {
    const c = cars[i];
    d.setUint8(o, c.slot);
    d.setUint8(o + 1, c.flags & 0xff);
    d.setUint8(o + 2, (c.k ?? 0) & 0xff);
    d.setUint8(o + 3, (c.slip & 15) | ((Math.max(0, Math.min(15, c.gear | 0))) << 4));
    d.setFloat32(o + 4, c.p[0], true);
    d.setFloat32(o + 8, c.p[1], true);
    d.setFloat32(o + 12, c.p[2], true);
    packQuat(d, o + 16, c.q);
    for (let k = 0; k < 3; k++) d.setInt16(o + 23 + k * 2, clamp16(c.v[k] * 100), true);
    for (let k = 0; k < 3; k++) d.setInt16(o + 29 + k * 2, clamp16(c.w[k] * 1000), true);
    d.setInt8(o + 35, Math.round(Math.max(-1, Math.min(1, c.steering)) * 127));
    d.setInt8(o + 36, Math.round(Math.max(-1, Math.min(1, c.throttle)) * 127));
    d.setUint8(o + 37, Math.max(0, Math.min(255, Math.round((c.rpm ?? 0) / 50))));
    d.setFloat32(o + 38, c.s ?? 0, true);
    o += CAR;
  }
  return buffer;
}

/** An ArrayBuffer from the fast lane -> { seq, time32, cars } (null: not this format or broken). */
export function decode(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < HEADER) return null;
  const d = new DataView(buffer);
  if (d.getUint8(0) !== VERSION) return null;
  const n = d.getUint8(7);
  if (buffer.byteLength < HEADER + n * CAR) return null;
  const cars = [];
  let o = HEADER;
  for (let i = 0; i < n; i++) {
    const wheels = d.getUint8(o + 3);
    const car = {
      slot: d.getUint8(o),
      flags: d.getUint8(o + 1),
      k: d.getUint8(o + 2),
      slip: wheels & 15,
      gear: wheels >> 4,
      p: [d.getFloat32(o + 4, true), d.getFloat32(o + 8, true), d.getFloat32(o + 12, true)],
      q: unpackQuat(d, o + 16),
      v: [0, 1, 2].map((k) => d.getInt16(o + 23 + k * 2, true) / 100),
      w: [0, 1, 2].map((k) => d.getInt16(o + 29 + k * 2, true) / 1000),
      steering: d.getInt8(o + 35) / 127,
      throttle: d.getInt8(o + 36) / 127,
      rpm: d.getUint8(o + 37) * 50,
      s: d.getFloat32(o + 38, true),
    };
    if (car.p.every(Number.isFinite) && Number.isFinite(car.s)) cars.push(car);
    o += CAR;
  }
  return { seq: d.getUint16(1, true), time32: d.getUint32(3, true), cars };
}

/** A packet's 32-bit time made whole again: the full server ms nearest to `now`. */
export function fullTime(time32, now) {
  const base = now - (now % 2 ** 32);
  let t = base + time32;
  if (t - now > 2 ** 31) t -= 2 ** 32;
  else if (now - t > 2 ** 31) t += 2 ** 32;
  return t;
}

function clamp16(x) {
  return Math.max(-32767, Math.min(32767, Math.round(x)));
}

/** The "smallest three": the largest component left out (it is the one the others give back best). */
function packQuat(d, o, q) {
  let big = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[big])) big = i;
  const sign = q[big] < 0 ? -1 : 1;
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  d.setUint8(o, big);
  let k = 0;
  for (let i = 0; i < 4; i++) {
    if (i === big) continue;
    d.setInt16(o + 1 + k * 2, clamp16(((q[i] * sign) / l) * Q), true);
    k++;
  }
}

function unpackQuat(d, o) {
  const big = d.getUint8(o) & 3;
  const q = [0, 0, 0, 0];
  let sum = 0;
  let k = 0;
  for (let i = 0; i < 4; i++) {
    if (i === big) continue;
    q[i] = d.getInt16(o + 1 + k * 2, true) / Q;
    sum += q[i] * q[i];
    k++;
  }
  q[big] = Math.sqrt(Math.max(0, 1 - sum));
  return q;
}
