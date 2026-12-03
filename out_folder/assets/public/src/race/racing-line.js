// A track's racing line: the gates the game's AI drives through (its VuAiWaypointEntity, in
// tracks/<id>.json `path`), from the start gate round to it again (each gate's NextPrimary),
// joined by a smooth curve (centripetal Catmull-Rom through the gates' middles) and measured in
// metres along it: a car is somewhere along it (s, from the start line) and across it (its offset
// to the right, within the gates' width). The shortcuts (a gate's NextAlternate, back to the main
// loop) count as the stretch of line they skip, so a car on one keeps its place in the race.
//
// The speed a car can take each stretch at comes from the curve's bend: no faster than it can go
// round it (sqrt(grip / curvature)) and slow enough to brake for what's coming.
//
// Where a car is (its s, its laps, whether it is on the track, where it is put back) comes from
// the game's own track sectors, shortcuts and shortcuts off shortcuts included: `sectors`
// (track-sectors.js). The curve here is what the AI drives along.
import * as THREE from 'three';
import { gameToScene } from '../garage-models.js';
import { TrackSectors } from './track-sectors.js';

const STEP = 1;                      // metres between samples
const UP = new THREE.Vector3(0, 1, 0);

export class RacingLine {
  /** gates: the track json's path; car: { topSpeed, grip, braking } (m/s, m/s^2). */
  constructor(gates, car) {
    const start = Math.max(0, gates.findIndex((g) => g.start));
    const loop = [];
    for (let i = start; Number.isInteger(i) && !loop.includes(i); i = gates[i].next) loop.push(i);
    const curve = new THREE.CatmullRomCurve3(loop.map((i) => gameToScene(gates[i].position)), true, 'centripetal');
    const length = curve.getLength();
    const n = Math.max(8, Math.ceil(length / STEP));
    curve.arcLengthDivisions = n * 2;
    curve.updateArcLengths();
    this.length = curve.getLength();
    this.count = n;
    this.step = this.length / n;
    this.points = new Float32Array(n * 3);
    this.rights = new Float32Array(n * 3);
    this.widths = new Float32Array(n);
    this.heading = new Float32Array(n);
    this.gateOf = new Uint16Array(n);              // the gate (in loop order) each sample's stretch starts at
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const right = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const u = k / n;
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t);
      right.crossVectors(t, UP).normalize();
      p.toArray(this.points, k * 3);
      right.toArray(this.rights, k * 3);
      this.heading[k] = Math.atan2(t.x, t.z);
      // the gate width where this sample lies: between the two gates of its stretch
      const along = curve.getUtoTmapping(u) * loop.length;
      const a = Math.floor(along) % loop.length;
      const f = along - Math.floor(along);
      this.widths[k] = gates[loop[a]].width * (1 - f) + gates[loop[(a + 1) % loop.length]].width * f;
      this.gateOf[k] = a;
    }
    this.loop = loop;
    this.recoverable = loop.map((g) => !gates[g].noRecovery);   // not where the game puts no recovered car (jumps, bridges)
    this.gateS = loop.map((g) => this.project(gameToScene(gates[g].position)).s);
    // a course whose finish line isn't its start line (Sunset Summit: from the mountain top down to
    // the beach, one lap): where the finish is along the lap, for the race's progress on the HUD
    const finish = loop.findIndex((g) => gates[g].finish);
    this.finishS = finish > 0 ? this.gateS[finish] : null;
    this.limits = this.#speedLimits(car);
    this.branches = this.#branches(gates, loop);
    this.sectors = new TrackSectors(gates, this);
  }

  /** The shortcuts: from a gate's NextAlternate along NextPrimary until the main loop again, each
   * a curve whose points carry the distance along the main line they stand for. */
  #branches(gates, loop) {
    const onLoop = new Map(loop.map((g, k) => [g, k]));
    const gateS = loop.map((g) => this.project(gameToScene(gates[g].position)).s);
    const out = [];
    const p = new THREE.Vector3();
    for (const g of loop) {
      let a = gates[g].alternate;
      if (!Number.isInteger(a)) continue;
      const chain = [g];
      while (Number.isInteger(a) && !onLoop.has(a) && !chain.includes(a)) {
        chain.push(a);
        a = gates[a].next;
      }
      if (!onLoop.has(a) || chain.length < 2) continue;
      chain.push(a);
      const curve = new THREE.CatmullRomCurve3(chain.map((i) => gameToScene(gates[i].position)), false, 'centripetal');
      const from = gateS[onLoop.get(g)];
      let to = gateS[onLoop.get(a)];
      if (to < from) to += this.length;              // round past the start line
      const m = Math.max(2, Math.ceil(curve.getLength() / STEP));
      const points = new Float32Array(m * 3);
      const along = new Float32Array(m);
      for (let k = 0; k < m; k++) {
        const u = k / (m - 1);
        curve.getPointAt(u, p).toArray(points, k * 3);
        along[k] = from + (to - from) * u;
      }
      out.push({ points, along, from, to });
    }
    return out;
  }

  /** Sample index and fraction for a distance along the line (any number of laps). */
  #at(s) {
    const x = ((s % this.length) + this.length) % this.length / this.step;
    const i = Math.floor(x) % this.count;
    return [i, (i + 1) % this.count, x - Math.floor(x)];
  }

  /** The point s metres along the line and `side` metres to its right. */
  point(s, side = 0, out = new THREE.Vector3()) {
    const [i, j, f] = this.#at(s);
    const P = this.points;
    const R = this.rights;
    for (let c = 0; c < 3; c++) {
      const base = P[i * 3 + c] * (1 - f) + P[j * 3 + c] * f;
      const r = R[i * 3 + c] * (1 - f) + R[j * 3 + c] * f;
      out.setComponent(c, base + r * side);
    }
    return out;
  }

  /** Which way the line runs there (horizontal angle, as Math.atan2(x, z)). */
  headingAt(s) {
    const [i, j, f] = this.#at(s);
    let d = this.heading[j] - this.heading[i];
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    return this.heading[i] + d * f;
  }

  widthAt(s) {
    const [i, j, f] = this.#at(s);
    return this.widths[i] * (1 - f) + this.widths[j] * f;
  }

  speedLimitAt(s) {
    const [i, j, f] = this.#at(s);
    return this.limits[i] * (1 - f) + this.limits[j] * f;
  }

  /** How sharply the line turns there (radians per metre, + to the right), for steering wheels. */
  bendAt(s) {
    let d = this.headingAt(s + 2) - this.headingAt(s - 2);
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    return -d / 4;
  }

  /** The nearest point of the line to a position: { s, side }. */
  project(position) {
    let best = 0;
    let bestD = Infinity;
    const P = this.points;
    for (let k = 0; k < this.count; k++) {
      const dx = P[k * 3] - position.x;
      const dy = P[k * 3 + 1] - position.y;
      const dz = P[k * 3 + 2] - position.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    const R = this.rights;
    const side = (position.x - P[best * 3]) * R[best * 3] + (position.z - P[best * 3 + 2]) * R[best * 3 + 2];
    return { s: best * this.step, side };
  }

  /** Where a car in trouble at s goes back on (the game recovers to its track sections): the gate
   * its stretch of line starts at, or further back to the first gate that allows recovering
   * (gates on jumps and bridges don't). Returns that gate's s, on the same lap count as s. */
  recoveryPoint(s) {
    const [i] = this.#at(s);
    let gate = this.gateOf[i];
    for (let tries = 0; tries < this.loop.length && !this.recoverable[gate]; tries++) {
      gate = (gate - 1 + this.loop.length) % this.loop.length;
    }
    let at = this.gateS[gate] + Math.floor(s / this.length) * this.length;
    while (at > s) at -= this.length;              // the gate is behind: on this lap or the one before
    return at;
  }

  /** A car's place along the line, looked for near where it last was (s, any number of laps
   * round, so the laps count): { s, side, off } (off: metres from the line). */
  follow(position, s, window = 60) {
    const n = this.count;
    const P = this.points;
    const k0 = Math.round(s / this.step);
    let best = k0;
    let bestD = Infinity;
    for (let d = -window; d <= window; d++) {
      const k = (((k0 + d) % n) + n) % n;
      const dx = P[k * 3] - position.x;
      const dy = P[k * 3 + 1] - position.y;
      const dz = P[k * 3 + 2] - position.z;
      const dd = dx * dx + dy * dy + dz * dz;
      if (dd < bestD) {
        bestD = dd;
        best = k0 + d;
      }
    }
    const k = ((best % n) + n) % n;
    const R = this.rights;
    let side = (position.x - P[k * 3]) * R[k * 3] + (position.z - P[k * 3 + 2]) * R[k * 3 + 2];
    let at = best * this.step;
    // or on a shortcut that stands for this part of the line
    const reach = window * this.step;
    const lap = Math.floor(s / this.length) * this.length;
    for (const b of this.branches) {
      for (const base of [lap - this.length, lap, lap + this.length]) {
        if (s < b.from + base - reach || s > b.to + base + reach) continue;
        const B = b.points;
        for (let j = 0; j < b.along.length; j++) {
          const dx = B[j * 3] - position.x;
          const dy = B[j * 3 + 1] - position.y;
          const dz = B[j * 3 + 2] - position.z;
          const dd = dx * dx + dy * dy + dz * dz;
          if (dd < bestD) {
            bestD = dd;
            at = b.along[j] + base;
            side = 0;
          }
        }
      }
    }
    return { s: at, side, off: Math.sqrt(bestD) };
  }

  /** The fastest each sample can be passed: the bends' limit, then braking for what follows. */
  #speedLimits({ topSpeed, grip, braking }) {
    const n = this.count;
    const v = new Float32Array(n);
    const smooth = 6;                                   // metres each side the bend is measured over
    for (let k = 0; k < n; k++) {
      let d = this.heading[(k + smooth) % n] - this.heading[(k - smooth + n) % n];
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      const curvature = Math.abs(d) / (2 * smooth * this.step);
      v[k] = Math.min(topSpeed, Math.sqrt(grip / Math.max(curvature, 1e-6)));
    }
    for (let pass = 0; pass < 2; pass++) {              // twice round: the loop has no end
      for (let k = n - 1; k >= 0; k--) {
        const next = v[(k + 1) % n];
        v[k] = Math.min(v[k], Math.sqrt(next * next + 2 * braking * this.step));
      }
    }
    return v;
  }
}
