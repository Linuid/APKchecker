// The game's track sectors (VuTrackManager 0x1401b8b90 / VuTrackSector 0x1401b9fe0): how the game
// knows where a car is on the track, shortcuts included, and where it puts a car back.
//
// Every link of the AI's racing line, a gate's NextPrimary and its NextAlternate (the shortcuts),
// is a sector: the quad between the two gates' ends, bounded by four planes (the first gate's
// edge, the two sides, the second gate's edge), with a line from gate middle to gate middle. The
// game (and this) keeps a car's sector while the car stays inside its four planes, else looks for
// the nearest sector of the car's section (0x1401b9080: the distance to the quad's edges, 0 when
// inside). A section is the stretch between two checkpoints (the gates flagged Start, CheckPoint or
// Finish, sorted by their distance round the lap, 0x1401b8f10): a car moves on to the next section
// when its origin crosses the next checkpoint's plane from behind, within the checkpoint's extents
// (0x14016ccd0, 0x14009da90); crossing the Finish gate counts a lap. Shortcut sectors belong to the
// section they start in, so a car on a shortcut is on the track.
//
// Where a car is along its sector is the ratio of its distances to the two gates' planes
// (0x14016cae0). The game adds that to the sector's distance from the start measured along the
// sectors themselves (0x1401b9320: the main loop first, then each shortcut on from where it
// leaves, by its own length); that distance picks where a car is put back (0x1401b9120). The web
// version's progress `s` (laps, places, the HUD, the AI) instead counts a shortcut as the stretch
// of the main line it skips (each shortcut sector covers its share of that stretch), so a car's
// place never jumps when it leaves or rejoins the main loop.
//
// There is no "too far from the line" rule in the game: a car is put back when it crashes, stays
// upside down or stuck, sinks, falls out of the world, stays in an out-of-bounds box, or (the
// player) drives the wrong way, measured against its own sector's direction.
import * as THREE from 'three';
import { gameToScene } from '../garage-models.js';

const CP_MIN = [-50, -10];           // VuAiWaypointEntity CheckPoint Min / Max Extents (X across, Y up)
const CP_MAX = [50, 50];

export class TrackSectors {
  /** gates: the track json's path (game axes); line: the RacingLine (its s along the main loop). */
  constructor(gates, line) {
    this.gates = gates.map((g) => gateGeometry(g));
    this.line = line;
    this.length = line.length;
    this.list = [];                   // every sector, in the game's order (each gate: primary, alternate)
    gates.forEach((g, i) => {
      if (Number.isInteger(g.next)) this.list.push(this.#sector(i, g.next, 'primary'));
      if (Number.isInteger(g.alternate)) this.list.push(this.#sector(i, g.alternate, 'alternate'));
    });
    const out = gates.map(() => ({ primary: null, alternate: null }));
    for (const sec of this.list) out[sec.a][sec.kind] = sec;
    this.out = out;
    for (const sec of this.list) {
      sec.next = [out[sec.b].primary, out[sec.b].alternate].filter(Boolean);
      for (const n of sec.next) (n.prev ??= []).push(sec);
    }
    for (const sec of this.list) sec.prev ??= [];
    this.#distances(gates);
    this.#checkpoints(gates);
    this.#webS(gates);
  }

  /** A sector from gate a to gate b (0x1401b9fe0). */
  #sector(a, b, kind) {
    const A = this.gates[a];
    const B = this.gates[b];
    const p0 = A.left; const p1 = A.right; const p2 = B.left; const p3 = B.right;
    const N = unit(cross(sub(p3, p1), sub(p0, p1)));
    const plane = (edge, through) => {
      const n = unit(cross(edge, N));
      return [n[0], n[1], n[2], -dot(n, through)];
    };
    const dir = sub(B.line, A.line);
    const length = Math.hypot(...dir);
    return {
      index: this.list.length, a, b, kind,
      corners: [p0, p1, p2, p3],
      planes: [plane(sub(p0, p1), p1), plane(sub(p1, p3), p1), plane(sub(p2, p0), p2), plane(sub(p3, p2), p2)],
      lineA: A.line, lineB: B.line,
      dir: length > 1e-6 ? dir.map((v) => v / length) : [0, 1, 0],
      length,
      recoverable: A.recovery && B.recovery,
      noAi: A.noAi,
      start: 0, section: -1, linked: false,
      s0: 0, sLen: 0,
    };
  }

  /** The game's distances from the start and section numbers (0x1401b8f10, 0x1401b9320): from the
   * Start gate along NextPrimary round the loop, then each shortcut on from where it leaves; a
   * section starts at every Start, CheckPoint or Finish gate. */
  #distances(gates) {
    let startGate = -1;
    for (const sec of this.list) if (gates[sec.a].start) startGate = sec.a;     // the last one, as the game
    if (startGate < 0) startGate = this.list[0]?.a ?? 0;
    this.startGate = startGate;
    const flagged = (g) => !!(gates[g].start || gates[g].checkpoint || gates[g].finish);
    const visit = (gate, section, dist, depth) => {
      let g = gate;
      for (let guard = 0; guard < 4096 && depth < 2048; guard++) {
        const prim = this.out[g]?.primary;
        if (flagged(g)) section += 1;
        if (!prim || prim.linked) break;
        Object.assign(prim, { start: dist, section, linked: prim.next.length > 0 });
        visit(prim.b, section, dist + prim.length, depth + 1);
        const alt = this.out[g].alternate;
        if (!alt) return;
        Object.assign(alt, { start: dist, section, linked: alt.next.length > 0 });
        dist += alt.length;
        g = alt.b;
      }
    };
    visit(startGate, -1, 0, 0);
    // the lap's length: from the start sector along the primary links
    const first = this.out[startGate]?.primary;
    let total = 0;
    for (let sec = first, n = 0; sec && n < this.list.length; n++) {
      total += sec.length;
      sec = sec.next[0];
      if (sec === first) break;
    }
    this.gameLength = total;
    this.startSector = first ?? this.list[0];
  }

  /** The checkpoints in order round the lap (sorted by their sector's distance, 0x1401b8c20). */
  #checkpoints(gates) {
    const list = [];
    for (const sec of this.list) if (sec.kind === 'primary' && (gates[sec.a].start || gates[sec.a].checkpoint || gates[sec.a].finish)) list.push(sec.a);
    list.sort((x, y) => this.out[x].primary.start - this.out[y].primary.start);
    this.checkpoints = list.map((g) => {
      const G = gates[g];
      return { gate: g, finish: !!G.finish, min: G.cpMin ?? CP_MIN, max: G.cpMax ?? CP_MAX, section: this.out[g].primary.section };
    });
    this.loops = !!this.startSector?.linked;
    // the Finish gate's section and the section before it (the lap's last stretch), for Progress #wrap
    const k = this.checkpoints.findIndex((c) => c.finish);
    const n = this.checkpoints.length;
    const before = k < 0 ? -1 : this.checkpoints[(k - 1 + n) % n].section;
    this.finish = k < 0 || before === this.checkpoints[k].section ? null : { section: this.checkpoints[k].section, before };
  }

  /** The web version's s over each sector: the main loop's by the racing line (gate to gate), a
   * shortcut's as its share (by the game's lengths) of the stretch of main line it skips, from where
   * it leaves to where it comes back (a shortcut off a shortcut: of what is left of that). */
  #webS(gates) {
    const L = this.length;
    const line = this.line;
    const gs = new Map();
    line.loop.forEach((g, k) => gs.set(g, line.gateS[k]));
    const startS = gs.get(this.startGate) ?? 0;
    // off-loop gates: along each chain from a known gate to the next known one
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (const sec of this.list) {
        if (!gs.has(sec.a) || gs.has(sec.b)) continue;
        const chain = [sec];
        let last = sec;
        while (!gs.has(last.b) && chain.length < 256) {
          const next = this.out[last.b]?.primary;
          if (!next || chain.includes(next)) break;
          chain.push(next);
          last = next;
        }
        if (!gs.has(last.b)) continue;
        const from = gs.get(sec.a);
        let to = gs.get(last.b);
        if (to < from) to += L;
        const total = chain.reduce((t, c) => t + c.length, 0) || 1;
        let run = 0;
        for (const c of chain.slice(0, -1)) {
          run += c.length;
          gs.set(c.b, from + (to - from) * (run / total));
        }
        changed = true;
      }
      if (!changed) break;
    }
    for (const sec of this.list) {
      const a = (gs.get(sec.a) ?? 0) - startS;
      let b = (gs.get(sec.b) ?? 0) - startS;
      if (b < a - 1e-6) b += L;              // round past the start line
      sec.s0 = a;
      sec.sLen = b - a;
    }
  }

  /** Signed distance of a point to a sector's plane k (+ inside). */
  static planeDist(sec, k, p) {
    const n = sec.planes[k];
    return n[0] * p[0] + n[1] * p[1] + n[2] * p[2] + n[3];
  }

  /** Whether a point is inside a sector (0x1401baa80). */
  inside(sec, p) {
    for (let k = 0; k < 4; k++) if (TrackSectors.planeDist(sec, k, p) < 0) return false;
    return true;
  }

  /** How far a point is from a sector: 0 inside, else the distance to its quad's edges (0x1401bab60). */
  distance(sec, p) {
    if (this.inside(sec, p)) return 0;
    const [p0, p1, p2, p3] = sec.corners;
    return Math.min(segmentDistance(p, p2, p3), segmentDistance(p, p3, p1), segmentDistance(p, p1, p0), segmentDistance(p, p0, p2));
  }

  /** The nearest sector to a point, of one section (0x1401b9080) or of all (section < 0, 0x1401b8fe0).
   * On a gate's plane (inside the sectors on both sides of it) the one it starts wins, not the one
   * it ends (a car put exactly on a checkpoint is past it). */
  nearest(p, section = -1) {
    let best = null;
    let bestD = Infinity;
    for (const sec of this.list) {
      if (section >= 0 && sec.section !== section) continue;
      const d = this.distance(sec, p);
      if (d < bestD || (d === 0 && bestD === 0 && this.fraction(best, p) >= 1 - 1e-6 && this.fraction(sec, p) < 1 - 1e-6)) {
        bestD = d;
        best = sec;
      }
    }
    return best ? { sector: best, distance: bestD } : null;
  }

  /** How far along a sector a point is: its distances to the two gates' planes (0x14016cae0),
   * as a ratio (0 at the first gate, 1 at the second; beyond them outside). */
  fraction(sec, p) {
    const dA = TrackSectors.planeDist(sec, 0, p);
    const dB = TrackSectors.planeDist(sec, 3, p);
    const sum = dA + dB;
    return Math.abs(sum) > 1e-6 ? dA / sum : 0;
  }

  /** A car's place on the track, kept from frame to frame: new Progress(...). */
  progress() {
    return new Progress(this);
  }

  /** Where the game puts a car back (0x1401b9120): of the sectors a car may be put back on (both
   * gates Allow Recovery) that start no further round the lap than the car's distance, the one the
   * car's distance falls in whose point there is nearest the car; else the one that ended the least
   * way back (its end). Without any, the start. Returns { sector, f, point, dir }. */
  recoveryPoint(gameDist, p) {
    const d = Math.max(0, gameDist);
    let inBest = null; let inD = Infinity;
    let backBest = null; let backOver = Infinity;
    for (const sec of this.list) {
      if (!sec.recoverable || sec.start > d) continue;
      const over = d - sec.start;
      if (over >= sec.length) {
        if (over - sec.length < backOver) {
          backOver = over - sec.length;
          backBest = sec;
        }
      } else {
        const f = over / sec.length;
        const q = lerp(sec.lineA, sec.lineB, f);
        const dist = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        if (dist < inD) {
          inD = dist;
          inBest = { sector: sec, f };
        }
      }
    }
    const pick = inBest ?? (backBest ? { sector: backBest, f: 1 } : { sector: this.startSector, f: 0 });
    return { ...pick, point: lerp(pick.sector.lineA, pick.sector.lineB, pick.f), dir: pick.sector.dir };
  }

  /** The web version's s (within the lap) at a place along a sector. */
  static s(sec, f) {
    return sec.s0 + Math.max(0, Math.min(1, f)) * sec.sLen;
  }
}

/** A car's place on the track, the game's way (its sector, its section, its next checkpoint, its
 * laps), and the web version's s from it. */
export class Progress {
  constructor(sectors) {
    this.sectors = sectors;
    this.sector = null;
    this.section = -1;
    this.next = 0;                     // index of the next checkpoint (VuCarEntity +0xc30)
    this.lapBase = 0;                  // metres of s for the laps counted (a multiple of the lap's s)
    this.prev = null;                  // the origin last frame (+0xc38)
    this.f = 0;
    this.s = 0;
    this.offset = 0;                   // metres of s still to take up after moving between overlapping sectors
    this.raw = null;
    this.gameDist = 0;                 // the game's distance round the lap (+0xc10)
    this.plan = false;                 // an AI car's: its sector follows its plan (update)
  }

  /** Put somewhere (the grid, swapped, online placed again): the nearest sector (of `section` if
   * given, 0x140043fc0; given the web version's s it should be at, of the sectors nearest, the one
   * whose s is closest to it), the section and next checkpoint from it, and the laps from `s` (the
   * sector's s taken to the lap that is nearest; without it, behind the start line is the lap before). */
  reset(p, s = null, section = -1) {
    const T = this.sectors;
    const L = T.length;
    let found = T.nearest(p, section) ?? T.nearest(p);
    if (s !== null && section < 0 && found) {
      const want = ((s % L) + L) % L;
      let best = null; let bestGap = Infinity;
      for (const sec of T.list) {
        if (T.distance(sec, p) > found.distance + 1) continue;
        const w = TrackSectors.s(sec, T.fraction(sec, p));
        const gap = Math.abs(((w - want + L / 2) % L + L) % L - L / 2);
        if (gap < bestGap) { bestGap = gap; best = sec; }
      }
      if (best) found = { sector: best, distance: T.distance(best, p) };
    }
    this.#place(found?.sector ?? T.startSector, null, p, s);
    return this;
  }

  /** Put on a sector at a fraction along it (the game's recovery: reset with that sector's section,
   * 0x1400257e0, 0x140043fc0), keeping the laps of `s` (where it was). Returns the new s. */
  put(sector, f, p, s) {
    this.#place(sector, f, p, s);
    return this.s;
  }

  #place(sector, f, p, s) {
    const T = this.sectors;
    const L = T.length;
    this.sector = sector;
    this.section = sector.section;
    const k = T.checkpoints.findIndex((c) => c.section === this.section);
    this.next = k < 0 || !T.checkpoints.length ? 0 : (k + 1) % T.checkpoints.length;
    this.f = f ?? T.fraction(sector, p);
    const within = TrackSectors.s(sector, this.f);
    this.lapBase = s === null ? (within > L / 2 ? -L : 0) : Math.round((s - within) / L) * L;
    this.prev = [p[0], p[1], p[2]];
    this.offset = 0;
    this.raw = null;
    this.#measure(p);
  }

  /** One frame: the car's origin p (game axes) and half its width (the checkpoints' margin).
   * Returns the web version's s. */
  update(p, halfWidth = 1) {
    const T = this.sectors;
    if (!this.sector) return this.reset(p).s;
    // the sector: kept while the car is inside it, else the nearest of its section (0x140043b00).
    // Where sectors overlap (a shortcut leaving the main line, the inside of a bend) the game takes
    // the first in its list; here the car goes on to a sector it left into (the next ones, else the
    // ones before) when it is inside one, so its s runs on smoothly
    const was = this.sector;
    if (this.plan) {
      // an AI car (VuAiDriver tick 0x14003baa0, currentSector 0x14003c470): its plan's first
      // sector, dropped for the next (0x1401b9790) once the car's fraction along it reaches 1, one
      // a frame; never the sector of a road it strays over. The web AI's plan is the primary chain
      if (T.fraction(this.sector, p) >= 1 && this.sector.next.length) this.sector = this.sector.next[0];
    } else if (!T.inside(this.sector, p)) {
      const on = this.sector.next.find((sec) => sec.section === this.section && T.inside(sec, p))
        ?? this.sector.prev.find((sec) => sec.section === this.section && T.inside(sec, p));
      const found = on ? { sector: on } : T.nearest(p, this.section);
      if (found) this.sector = found.sector;
    }
    this.f = T.fraction(this.sector, p);
    // a shortcut's s runs faster than the main line's over the same ground: where the car moves
    // from one to the other off a gate (overlapping sectors), the difference is taken up over the
    // next metres (a quarter of each metre of progress), so s, the laps and the places don't jump.
    // Not clamped: a car passing over another stretch of its section (SwampB's shortcut crosses
    // above the main road's W20..W21, 109 m of s apart) is on that sector for a frame, and the
    // two differences must cancel
    if (this.sector !== was) {
      let d = TrackSectors.s(was, T.fraction(was, p)) - TrackSectors.s(this.sector, this.f);
      d -= Math.round(d / T.length) * T.length;          // not the lap: that the Finish gate counts
      this.offset += d;
      if (this.raw !== null) this.raw -= d;             // the switch itself is no progress
    }
    this.#measure(p);
    // the next checkpoint crossed (0x14016ccd0): on to its section; the Finish gate counts a lap
    const cp = T.checkpoints[this.next];
    if (cp && this.prev && crossed(T.gates[cp.gate], this.prev, p, halfWidth, cp)) {
      this.section = cp.section;
      if (cp.finish) this.lapBase += T.length;
      this.next = T.loops ? (this.next + 1) % T.checkpoints.length : Math.min(this.next + 1, T.checkpoints.length);
    }
    this.prev = [p[0], p[1], p[2]];
    return this.s;
  }

  /** Laps to add at the start line (-1, 0 or 1): the lap is counted where the car's origin crosses
   * the Finish gate's plane (0x14016ccd0), but its sector changes at the sector's B edge, which on a
   * slope (tilted with the sector) is a little before or after it, and an AI's plan moves on at that
   * edge whatever its section; meanwhile the car's s is taken as if both were on the line, so it
   * doesn't jump a lap for those frames (web choice: the game's +0xc14 does jump). */
  #wrap(sec) {
    const F = this.sectors.finish;
    if (!F || !this.sectors.loops) return 0;
    if (this.section === F.before && sec.section === F.section) return 1;
    if (this.section === F.section && sec.section === F.before) return -1;
    return 0;
  }

  #measure(p) {
    const sec = this.sector;
    const raw = this.lapBase + this.#wrap(sec) * this.sectors.length + TrackSectors.s(sec, this.f);
    if (this.offset) {
      const moved = Math.abs(raw - (this.raw ?? raw));
      this.offset -= Math.sign(this.offset) * Math.min(Math.abs(this.offset), 0.25 * moved);
    }
    this.raw = raw;
    this.s = raw + this.offset;
    this.gameDist = sec.start + sec.length * this.f;
    this.onBranch = sec.kind === 'alternate' || !this.sectors.line.loop.includes(sec.a);
    this.distance = this.sectors.distance(sec, p);
  }
}

/** A gate's ends, middle and line point (game axes). Gates only turn about Z: the X axis is the
 * forward axis turned right. */
function gateGeometry(g) {
  const f = g.forward;
  const n = Math.hypot(f[0], f[1]) || 1;
  const X = [f[1] / n, -f[0] / n, 0];
  const half = g.width / 2;
  const p = g.position;
  const at = (k) => [p[0] + X[0] * k, p[1] + X[1] * k, p[2] + X[2] * k];
  return {
    position: p, X, Y: [f[0] / n, f[1] / n, 0], Z: [0, 0, 1],
    left: at(-half), right: at(half), line: at((g.lateral ?? 0) * half),
    recovery: !g.noRecovery, noAi: !!g.noAi,
  };
}

/** Whether a car's origin crossed a checkpoint gate between two frames (0x14009da90): from behind
 * its plane to in front of it, where it crossed within the gate's extents (across and up) widened
 * by half the car's width. */
function crossed(G, a, b, r, cp) {
  const da = dot(G.Y, sub(a, G.position));
  const db = dot(G.Y, sub(b, G.position));
  if (!(da < 0 && db >= 0)) return false;
  const t = -da / (db - da);
  const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const x = dot(G.X, sub(q, G.position));
  const z = dot(G.Z, sub(q, G.position));
  return cp.min[0] < x + r && x - r < cp.max[0] && cp.min[1] < z + r && z - r < cp.max[1];
}

function segmentDistance(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return Math.hypot(a[0] + ab[0] * t - p[0], a[1] + ab[1] * t - p[1], a[2] + ab[2] * t - p[2]);
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function unit(a) { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; }
function lerp(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }

/** A sector's direction as the scene's heading (Math.atan2(x, z) of the scene vector), as
 * RacingLine.headingAt gives it. */
export function headingOf(sec) {
  const v = gameToScene(sec.dir);
  return Math.atan2(v.x, v.z);
}

export const _test = { gateGeometry, crossed, segmentDistance, THREE };
