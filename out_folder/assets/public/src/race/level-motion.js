// The game's motions of level things (VuKeyframeMotionEntity, VuRotateMotionEntity), as its code
// moves them. Game axes (X right, Y forward, Z up); poses are { p: [x, y, z], q: [x, y, z, w] }.
// - A keyframe motion's keys are its VuKeyframeEntity children: a time and a world transform each,
//   sorted and shifted to start at 0 (0x1401f8460). Its Curve Type (0x1401f9ea0):
//   Linear: straight between keys, turning by slerp.
//   Cubic: a cubic spline through the keys' positions by time (Numerical Recipes' spline(), 0x140290d50,
//     with end slopes: none with Ease In/Out, else the first and last spans' (their average when it
//     loops); 0x1401f8640), evaluated per span (0x140290be0); turning by slerp.
//   Cubic Euler: positions as Cubic, the turn as a cubic spline of each Euler angle (0x1401f88c0,
//     angles unwrapped key to key; Rz Ry Rx).
//   Spline: a Hermite curve through the keys with Catmull-Rom tangents scaled to each span's time and
//     a made-up key past each end (mirrored, or the loop's other end; 0x1401f8c90, 0x1402f9ba0), by
//     time (0x1402f9fd0); turning between keys (the game's squad: every Spline motion in the levels
//     either keeps its turn or has keys all turned alike, where the two agree).
//   Ease In/Out (Linear and Spline only) runs the time through 3s^2 - 2s^3 (0x1401f98e0).
// - A rotate motion (0x1401faf00) turns its entity about Axis (its own axis when Local) at Speed from
//   where it was when the motion started (0x1401fadf0), the angle kept within -pi..pi.

export const CURVE = { LINEAR: 0, CUBIC: 1, CUBIC_EULER: 2, SPLINE: 3 };

export class KeyframeCurve {
  /** node: tracks/<id>.json dynamics keyframe node ({ keys: [{ t, p, q }], curve, loop, ease }). */
  constructor(node) {
    this.keys = node.keys;
    this.curve = node.curve ?? CURVE.LINEAR;
    this.loop = !!node.loop;
    this.ease = !!node.ease;
    const n = this.keys.length;
    this.duration = n ? this.keys[n - 1].t : 0;
    this.times = this.keys.map((k) => k.t);
    if (n < 2) return;
    if (this.curve === CURVE.CUBIC || this.curve === CURVE.CUBIC_EULER) this.#cubic();
    if (this.curve === CURVE.CUBIC_EULER) this.#cubicEuler();
    if (this.curve === CURVE.SPLINE) this.#spline();
  }

  /** The pose at time t (0..duration), into out. */
  pose(t, out) {
    const n = this.keys.length;
    // the span: the last key (but the last one) at or before t
    let i = 0;
    for (let k = 0; k < n - 1; k++) if (this.times[k] <= t) i = k;
    const j = i + 1;
    const a = this.keys[i]; const b = this.keys[j];
    const s = (t - a.t) / (b.t - a.t);
    switch (this.curve) {
      case CURVE.CUBIC:
        this.#cubicAt(i, j, s, out.p);
        slerp(a.q, b.q, s, out.q);
        break;
      case CURVE.CUBIC_EULER:
        this.#cubicAt(i, j, s, out.p);
        this.#eulerAt(i, j, s, out.q);
        break;
      case CURVE.SPLINE:
        this.#splineAt(t, out.p);
        slerp(a.q, b.q, s, out.q);
        break;
      default:
        for (let c = 0; c < 3; c++) out.p[c] = (1 - s) * a.p[c] + s * b.p[c];
        slerp(a.q, b.q, s, out.q);
    }
    return out;
  }

  /** A key's pose. */
  key(i, out) {
    const k = this.keys[i];
    for (let c = 0; c < 3; c++) out.p[c] = k.p[c];
    for (let c = 0; c < 4; c++) out.q[c] = k.q[c];
    return out;
  }

  // ---- Cubic: second derivatives per axis -----------------------------------------------------------

  #cubic() {
    const { keys, times } = this;
    const n = keys.length;
    const slope = (i, j, c) => (keys[j].p[c] - keys[i].p[c]) / (times[j] - times[i]);
    this.y2 = [0, 1, 2].map((c) => {
      let start = 0; let end = 0;
      if (!this.ease) {
        start = slope(0, 1, c);
        end = slope(n - 2, n - 1, c);
        if (this.loop) start = end = (start + end) * 0.5;
      }
      return spline(times, keys.map((k) => k.p[c]), start, end);
    });
  }

  #cubicAt(i, j, s, out) {
    const h = this.times[j] - this.times[i];
    const a = 1 - s;
    const ka = a * a * a - a; const kb = s * s * s - s;
    for (let c = 0; c < 3; c++) {
      const y2 = this.y2[c];
      out[c] = ((kb * y2[j] + ka * y2[i]) * h * h) / 6 + s * this.keys[j].p[c] + a * this.keys[i].p[c];
    }
  }

  // ---- Cubic Euler: the turn's angles as cubic splines ------------------------------------------------

  #cubicEuler() {
    const { keys, times } = this;
    const n = keys.length;
    const angles = keys.map((k) => euler(k.q));
    const raw = angles.map((e) => [...e]);
    for (let k = 1; k < n; k++) {
      for (let c = 0; c < 3; c++) {
        const f = (angles[k][c] - angles[k - 1][c] + Math.PI) / (2 * Math.PI);
        angles[k][c] = (f - Math.floor(f)) * 2 * Math.PI - Math.PI + angles[k - 1][c];
      }
    }
    this.angles = angles;
    // end slopes (0x1401fa190): the first and last spans' angle changes a second, from the keys' own
    // angles (not unwrapped) and with the game's sign: the earlier key's angle less the later one's
    const rate = (i, j, c) => (times[i] < times[j] ? (raw[i][c] - raw[j][c]) / (times[j] - times[i]) : 0);
    this.e2 = [0, 1, 2].map((c) => {
      let start = 0; let end = 0;
      if (!this.ease) {
        start = rate(0, 1, c);
        end = rate(n - 2, n - 1, c);
        if (this.loop) start = end = (start + end) * 0.5;
      }
      return spline(times, angles.map((e) => e[c]), start, end);
    });
  }

  #eulerAt(i, j, s, out) {
    const h = this.times[j] - this.times[i];
    const a = 1 - s;
    const ka = a * a * a - a; const kb = s * s * s - s;
    const e = [0, 1, 2].map((c) => ((kb * this.e2[c][j] + ka * this.e2[c][i]) * h * h) / 6 + s * this.angles[j][c] + a * this.angles[i][c]);
    fromEuler(e, out);
  }

  // ---- Spline: Hermite spans with Catmull-Rom tangents ---------------------------------------------------

  #spline() {
    const { keys } = this;
    const n = keys.length;
    const T = keys[n - 1].t - keys[0].t;
    const ext = [];
    if (this.loop) {
      ext.push({ p: keys[n - 2].p, t: keys[n - 2].t - T });
    } else {
      ext.push({ p: keys[0].p.map((v, c) => v + (v - keys[1].p[c])), t: keys[0].t + (keys[0].t - keys[1].t) });
    }
    for (const k of keys) ext.push({ p: k.p, t: k.t });
    if (this.loop) {
      ext.push({ p: keys[1].p, t: keys[1].t + T });
    } else {
      const a = keys[n - 1]; const b = keys[n - 2];
      ext.push({ p: a.p.map((v, c) => v + (v - b.p[c])), t: a.t + (a.t - b.t) });
    }
    this.spans = [];
    for (let k = 0; k + 3 < ext.length; k++) {
      const [e0, e1, e2, e3] = [ext[k], ext[k + 1], ext[k + 2], ext[k + 3]];
      const f = (e2.t - e1.t) / (e2.t - e0.t);
      const g = (e2.t - e1.t) / (e3.t - e1.t);
      const m1 = [0, 1, 2].map((c) => f * (e2.p[c] - e0.p[c]));
      const m2 = [0, 1, 2].map((c) => g * (e3.p[c] - e1.p[c]));
      const d = [0, 1, 2].map((c) => e2.p[c] - e1.p[c]);
      this.spans.push({
        t0: e1.t, t1: e2.t, inv: 1 / (e2.t - e1.t),
        c0: [...e1.p], c1: m1,
        c2: [0, 1, 2].map((c) => 3 * d[c] - 2 * m1[c] - m2[c]),
        c3: [0, 1, 2].map((c) => -2 * d[c] + m1[c] + m2[c]),
      });
    }
  }

  #splineAt(t, out) {
    const spans = this.spans;
    let span; let u;
    if (t <= spans[0].t0) { span = spans[0]; u = 0; }
    else if (spans[spans.length - 1].t1 <= t) { span = spans[spans.length - 1]; u = 1; }
    else {
      span = spans.find((s) => t < s.t1) ?? spans[spans.length - 1];
      u = (t - span.t0) * span.inv;
    }
    for (let c = 0; c < 3; c++) out[c] = ((span.c3[c] * u + span.c2[c]) * u + span.c1[c]) * u + span.c0[c];
  }
}

/** Numerical Recipes' spline (the game's 0x140290d50): second derivatives of the cubic spline through
 * (x, y) with the given end slopes. */
export function spline(x, y, yp1, ypn) {
  const n = x.length;
  const y2 = new Float64Array(n);
  const u = new Float64Array(n);
  y2[0] = -0.5;
  u[0] = (3 / (x[1] - x[0])) * ((y[1] - y[0]) / (x[1] - x[0]) - yp1);
  for (let i = 1; i < n - 1; i++) {
    const sig = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]);
    const p = sig * y2[i - 1] + 2;
    y2[i] = (sig - 1) / p;
    const d = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1]);
    u[i] = ((6 * d) / (x[i + 1] - x[i - 1]) - sig * u[i - 1]) / p;
  }
  const qn = 0.5;
  const un = (3 / (x[n - 1] - x[n - 2])) * (ypn - (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]));
  y2[n - 1] = (un - qn * u[n - 2]) / (qn * y2[n - 2] + 1);
  for (let k = n - 2; k >= 0; k--) y2[k] = y2[k] * y2[k + 1] + u[k];
  return y2;
}

/** The game's slerp (0x140291950): the short way round, straight when the turn is tiny. */
export function slerp(a, b, t, out) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let sa = 1;
  if (d < 0) { d = -d; sa = -1; }
  const theta = Math.acos(Math.min(1, d));
  if (theta <= 1.1920929e-7) {
    for (let c = 0; c < 4; c++) out[c] = a[c];
    return out;
  }
  const s = Math.sin(theta);
  const ka = (Math.sin(theta - theta * t) / s) * sa;
  const kb = Math.sin(theta * t) / s;
  for (let c = 0; c < 4; c++) out[c] = b[c] * kb + a[c] * ka;
  return out;
}

/** Euler angles (x, y, z) of a turn, m = Rz Ry Rx (the game's 0x1402918a0). */
export function euler(q) {
  const m = rotation(q);
  return [Math.atan2(m[7], m[8]), Math.asin(Math.max(-1, Math.min(1, -m[6]))), Math.atan2(m[3], m[0])];
}

/** The turn Rz Ry Rx of Euler angles (the game's 0x1402473f0), as a quaternion. */
export function fromEuler(e, out) {
  const [cx, sx] = [Math.cos(e[0] / 2), Math.sin(e[0] / 2)];
  const [cy, sy] = [Math.cos(e[1] / 2), Math.sin(e[1] / 2)];
  const [cz, sz] = [Math.cos(e[2] / 2), Math.sin(e[2] / 2)];
  // qz * qy * qx
  out[0] = sx * cy * cz - cx * sy * sz;
  out[1] = cx * sy * cz + sx * cy * sz;
  out[2] = cx * cy * sz - sx * sy * cz;
  out[3] = cx * cy * cz + sx * sy * sz;
  return out;
}

/** Row-major 3x3 of a quaternion (column j = the turned axis j). */
export function rotation(q, out = new Array(9)) {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
  out[6] = 2 * (x * z - y * w); out[7] = 2 * (y * z + x * w); out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

/** A quaternion of a column-major 4x4's turn (unscaled). */
export function quaternionOf(m, out = [0, 0, 0, 1]) {
  const [m00, m10, m20] = [m[0], m[1], m[2]];
  const [m01, m11, m21] = [m[4], m[5], m[6]];
  const [m02, m12, m22] = [m[8], m[9], m[10]];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    out[3] = 0.25 * s; out[0] = (m21 - m12) / s; out[1] = (m02 - m20) / s; out[2] = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    out[3] = (m21 - m12) / s; out[0] = 0.25 * s; out[1] = (m01 + m10) / s; out[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    out[3] = (m02 - m20) / s; out[0] = (m01 + m10) / s; out[1] = 0.25 * s; out[2] = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    out[3] = (m10 - m01) / s; out[0] = (m02 + m20) / s; out[1] = (m12 + m21) / s; out[2] = 0.25 * s;
  }
  return out;
}

/** The turn about a unit axis by an angle (the game's 0x1401fa920), as a column-major 4x4. */
export function axisAngle(axis, angle, out = new Array(16)) {
  const [x, y, z] = axis;
  const s = Math.sin(angle); const c = Math.cos(angle); const t = 1 - c;
  out[0] = t * x * x + c; out[1] = t * x * y + s * z; out[2] = t * x * z - s * y; out[3] = 0;
  out[4] = t * x * y - s * z; out[5] = t * y * y + c; out[6] = t * y * z + s * x; out[7] = 0;
  out[8] = t * x * z + s * y; out[9] = t * y * z - s * x; out[10] = t * z * z + c; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}
