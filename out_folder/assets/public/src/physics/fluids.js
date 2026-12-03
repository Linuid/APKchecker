// How a car floats: the game's water physics for a car, ported from the Windows exe (VuCarChassis
// with its VuFluidsObject; the addresses are the exe's functions). Self-contained: it reads the
// car's state (CarPhysics: P, R, V, W, com, mass, inertia, contacts) and adds forces to it.
//
// The game floats a car on a closed, low-poly hull (physics.json car.fluids.mesh, the car's
// VuFluidsMeshAsset) instead of its collision box. Each physics step (1/90 s) it:
// - puts the hull where the car is and asks the water for its height (and flow) under every
//   vertex; a vertex below the surface is "in water"; the edges crossing the surface are cut
//   where they meet it (0x1402873d0),
// - cuts every hull triangle at the water line and, for each part under the water, takes the
//   prism between it and the surface above: its volume pushes (Water Buoyancy Density x volume x
//   gravity) up under a face that looks down and down on one that looks up, so the sum is the
//   weight of the water the hull displaces, with a torque about the Hydrodynamic Center
//   (0x140287de0); the parts also give the wetted area, the water's average normal and flow,
// - adds skin friction (Water Drag Density, Lat / Long Skin Friction Coeff, the wetted area, the
//   speed squared, only a share of the car's speed above Lin Vel Speed 0: the car planes), a
//   damping push up the water's normal while the car sinks (Water Damping Coeff x mass x speed
//   squared), twice the buoyancy again once the whole hull is under, and keeps the water from
//   throwing the car back out faster than it went in (0x140056f00),
// - in the water only: the chassis' Aero Lift (a down force at speed, 0x1400576c0) and its Water
//   Power Slide Coeff (0 for every car, 0x140058150); upside down in the water it rolls the car
//   back over (0x140057a80) instead of its stability and steering.
// Once a frame (frame()) it keeps the chassis' timers and says what the effects and the sounds
// should do (0x1400562f0): the splash sound as the hull goes in, the big splash (Big Splash
// Threshold into the water), the wake, the water recovery (0x14002ad60); spray() and
// wheelSplashes() give the spray along the water line (VuPfxEmitCarChassis, 0x1401b41e0) and the
// tyres' splashes. The game's axes: X right, Y forward, Z up; metres, seconds, kilograms.

const MPH = 0.44704;                 // m/s in a mile an hour
const TO_MPH = 2.2369363;            // and back, as the exe writes it
const EPSILON = 1.1920929e-7;        // FLT_EPSILON, the exe's "nothing"
const NO_WATER = -1.7014117e38;      // 0xfeffffff: the height a point outside every surface gets
const FLT_MAX = 3.4028235e38;
const DEG = Math.PI / 180;
const MAX_WAVE_HEIGHT = 5;           // VuWaterSurfaceEntity's default Max Wave Height / Depth (m)

export const WATER = 1;              // a surface's flags (its desc +0x48): water (0x14020a540)
export const LAVA = 2;               // and lava (VuLavaSurfaceEntity, 0x1400aedf0)

/** The water surfaces of a track (tracks/<id>.json water.surfaces, and lava ones with `lava`):
 * rectangles { center [x, y, z], size [x, y], angle (degrees about Z), depth (Max Wave Depth),
 * height (Max Wave Height), lava }. A point is in a surface when it is inside the rectangle and
 * between z - depth and z + height (0x140265770); options.waves(x, y, out) may add waves to the
 * flat height: out = [dz, flowX, flowY, flowZ] (added to, starts at 0). */
export class WaterSurfaces {
  constructor(list = [], options = {}) {
    this.list = list.map((s) => {
      const a = (s.angle ?? 0) * DEG;
      return {
        x: s.center[0], y: s.center[1], z: s.center[2] ?? 0,
        c: Math.cos(a), s: Math.sin(a),
        hx: s.size[0] / 2, hy: s.size[1] / 2,
        depth: s.depth ?? (s.lava ? 10 : MAX_WAVE_HEIGHT),
        height: s.height ?? (s.lava ? 10 : MAX_WAVE_HEIGHT),
        flags: s.lava ? LAVA : WATER,
        source: s,
      };
    });
    this.waves = options.waves ?? null;
    this.tmp = [0, 0, 0];
    this.wave = [0, 0, 0, 0];
    this.found = [];
  }

  /** From a track's info (tracks/<id>.json): its water surfaces, and its lava ones if exported. */
  static fromTrack(info, options) {
    const water = info?.water?.surfaces ?? [];
    const lava = (info?.lava?.surfaces ?? []).map((s) => ({ ...s, lava: true }));
    return new WaterSurfaces([...water, ...lava], options);
  }

  /** The point's offset in the surface's frame: [along X, along Y, above]. */
  #local(w, x, y, z, out) {
    const dx = x - w.x; const dy = y - w.y;
    out[0] = dx * w.c + dy * w.s;
    out[1] = -dx * w.s + dy * w.c;
    out[2] = z - w.z;
    return out;
  }

  /** 0x140265770: inside the rectangle (grown by margin) and within its depth and height. */
  contains(w, x, y, z, margin = 0) {
    const l = this.#local(w, x, y, z, this.tmp);
    return Math.abs(l[0]) <= margin + w.hx && Math.abs(l[1]) <= margin + w.hy
      && l[2] <= margin + w.height && -(margin + w.depth) <= l[2];
  }

  /** 0x140267ea0 with 0x140265880: the highest surface over a point (inside its rectangle, not
   * deeper than its depth), or null; the car keeps its flags (car +0x9d4) from it. */
  under(x, y, z) {
    let best = null;
    for (const w of this.list) {
      const l = this.#local(w, x, y, z, this.tmp);
      if (Math.abs(l[0]) <= w.hx && Math.abs(l[1]) <= w.hy && -w.depth <= l[2] && (!best || w.z > best.z)) best = w;
    }
    return best;
  }

  /** The water's height (and flow) at n points (xyz, stride 3), for a body whose points lie in a
   * circle (cx, cy, cz, r) with top maxZ (VuWater 0x140266a70): the surfaces the circle reaches;
   * if just one and the circle is well inside it, every point gets its height (0x140265990, the
   * flat fast path), else each point the first surface it is in, NO_WATER in none. */
  heights(points, n, h, flow, cx, cy, cz, r, maxZ) {
    const found = this.found;
    found.length = 0;
    for (const w of this.list) if (found.length < 8 && this.contains(w, cx, cy, cz, r)) found.push(w);
    flow.fill(0, 0, n * 3);
    if (!found.length) {
      h.fill(NO_WATER, 0, n);
      return 0;
    }
    const one = found.length === 1 ? found[0] : null;
    let whole = false;
    if (one) {
      const l = this.#local(one, cx, cy, cz, this.tmp);
      whole = Math.abs(l[0]) + r <= one.hx && Math.abs(l[1]) + r <= one.hy && one.z - one.depth <= maxZ;
    }
    for (let i = 0; i < n; i++) {
      const x = points[i * 3]; const y = points[i * 3 + 1]; const z = points[i * 3 + 2];
      let w = whole ? one : null;
      if (!w) for (const s of found) if (this.contains(s, x, y, z, 0)) { w = s; break; }
      if (!w) { h[i] = NO_WATER; continue; }
      h[i] = w.z;
      if (this.waves) {
        const t = this.wave;
        t[0] = 0; t[1] = 0; t[2] = 0; t[3] = 0;
        this.waves(x, y, t);
        h[i] += t[0]; flow[i * 3] += t[1]; flow[i * 3 + 1] += t[2]; flow[i * 3 + 2] += t[3];
      }
    }
    return found.length;
  }

  /** The water's height at one point, or NO_WATER. */
  heightAt(x, y, z) {
    const p = [x, y, z]; const h = [0]; const f = [0, 0, 0];
    this.heights(p, 1, h, f, x, y, z, 0, z);
    return h[0];
  }
}

/** A fluids mesh (physics.json fluids.mesh) and the working records the game keeps for it: each
 * vertex's world position, water height and flow and whether it is under; each edge's point
 * where it crosses the surface (VuFluidsObject, constructor 0x1402870d0). */
class Hull {
  constructor(mesh) {
    this.nv = mesh.verts.length;
    this.ne = mesh.edges.length;
    this.nt = mesh.tris.length;
    this.local = Float64Array.from(mesh.verts.flat());
    this.edges = Int32Array.from(mesh.edges.flat());
    this.tris = Int32Array.from(mesh.tris.flat());
    this.triEdges = Int32Array.from(mesh.triEdges.flat());   // edge i joins the tri's vertices i and i+1
    this.areas = Float64Array.from(mesh.areas);
    this.normals = Float64Array.from(mesh.normals.flat());    // outward
    this.centroids = Float64Array.from(mesh.centroids.flat());
    this.volume = mesh.volume;
    const { min, max } = mesh.aabb;
    this.centre = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    this.radius = Math.hypot((max[0] - min[0]) / 2, (max[1] - min[1]) / 2);
    this.p = new Float64Array(this.nv * 3);     // world position
    this.w = new Float64Array(this.nv * 3);     // the water's flow there
    this.h = new Float64Array(this.nv);         // the water's height over it
    this.below = new Uint8Array(this.nv);
    this.ep = new Float64Array(this.ne * 3);    // where each crossing edge meets the water
    this.ew = new Float64Array(this.ne * 3);
    this.eh = new Float64Array(this.ne);
    this.cross = new Uint8Array(this.ne);
    this.inWater = false;                       // any vertex under (+0x60)
    this.minDepth = FLT_MAX;                    // the lowest vertex's height over the water (+0x6c)
  }

  /** 0x1402873d0: the hull at the model origin O with rotation R (row-major, columns = the car's
   * axes), its water heights, which vertices are under and where the edges cross. */
  place(O, R, surfaces) {
    const { nv, ne, local, p, w, h, below, edges } = this;
    let maxZ = -FLT_MAX;
    for (let i = 0; i < nv; i++) {
      const x = local[i * 3]; const y = local[i * 3 + 1]; const z = local[i * 3 + 2];
      p[i * 3] = O[0] + R[0] * x + R[1] * y + R[2] * z;
      p[i * 3 + 1] = O[1] + R[3] * x + R[4] * y + R[5] * z;
      p[i * 3 + 2] = O[2] + R[6] * x + R[7] * y + R[8] * z;
      if (p[i * 3 + 2] > maxZ) maxZ = p[i * 3 + 2];
    }
    const [lx, ly, lz] = this.centre;
    const cx = O[0] + R[0] * lx + R[1] * ly + R[2] * lz;
    const cy = O[1] + R[3] * lx + R[4] * ly + R[5] * lz;
    const cz = O[2] + R[6] * lx + R[7] * ly + R[8] * lz;
    surfaces.heights(p, nv, h, w, cx, cy, cz, this.radius, maxZ);
    let any = false;
    let minDepth = FLT_MAX;
    for (let i = 0; i < nv; i++) {
      const d = p[i * 3 + 2] - h[i];
      below[i] = d < 0 ? 1 : 0;
      if (d < minDepth) minDepth = d;
      any ||= d < 0;
    }
    this.inWater = any;
    this.minDepth = minDepth;
    const { ep, ew, eh, cross } = this;
    for (let e = 0; e < ne; e++) {
      const a = edges[e * 2]; const b = edges[e * 2 + 1];
      cross[e] = below[a] ^ below[b];
      if (!cross[e]) continue;
      const da = p[a * 3 + 2] - h[a];
      const t = -da / (p[b * 3 + 2] - h[b] - da);
      for (let k = 0; k < 3; k++) {
        ep[e * 3 + k] = (p[b * 3 + k] - p[a * 3 + k]) * t + p[a * 3 + k];
        ew[e * 3 + k] = (w[b * 3 + k] - w[a * 3 + k]) * t + w[a * 3 + k];
      }
      eh[e] = (h[b] - h[a]) * t + h[a];
    }
  }
}

// a part of a triangle under the water: three points (x, y, z, height, flow x, y, z)
const PART = new Float64Array(3 * 7);

/** Copies a hull vertex (v >= 0) or edge crossing (v = -1 - edge) into PART's slot k. */
function load(hull, v, k) {
  const o = k * 7;
  if (v >= 0) {
    PART[o] = hull.p[v * 3]; PART[o + 1] = hull.p[v * 3 + 1]; PART[o + 2] = hull.p[v * 3 + 2];
    PART[o + 3] = hull.h[v];
    PART[o + 4] = hull.w[v * 3]; PART[o + 5] = hull.w[v * 3 + 1]; PART[o + 6] = hull.w[v * 3 + 2];
  } else {
    const e = -1 - v;
    PART[o] = hull.ep[e * 3]; PART[o + 1] = hull.ep[e * 3 + 1]; PART[o + 2] = hull.ep[e * 3 + 2];
    PART[o + 3] = hull.eh[e];
    PART[o + 4] = hull.ew[e * 3]; PART[o + 5] = hull.ew[e * 3 + 1]; PART[o + 6] = hull.ew[e * 3 + 2];
  }
}

/** Half the length of (P1 - P0) x (P2 - P0): a part's area. */
function partArea() {
  const ax = PART[7] - PART[0]; const ay = PART[8] - PART[1]; const az = PART[9] - PART[2];
  const bx = PART[14] - PART[0]; const by = PART[15] - PART[1]; const bz = PART[16] - PART[2];
  return Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) * 0.5;
}

/** What the water does to a hull (0x140287de0), into `out`: the buoyancy force and its torque
 * about the Hydrodynamic Center (world point H), the submerged volume, the wetted area, the
 * water's average normal and flow. rho: Water Buoyancy Density; g: gravity (vector). */
function buoyancy(hull, R, H, rho, g, out) {
  const F = out.force; const T = out.torque; const N = out.normal; const W = out.flow;
  F[0] = F[1] = F[2] = 0; T[0] = T[1] = T[2] = 0;
  N[0] = N[1] = N[2] = 0; W[0] = W[1] = W[2] = 0;
  let volume = 0; let area = 0;
  const { tris, triEdges, normals, areas, below, cross } = hull;

  const part = (pieceArea, sign) => {
    // the water surface over the part: the plane through (x, y, height) of its points, turned up,
    // weighted by the smaller of its area and the part's
    const ex = PART[7] - PART[0]; const ey = PART[8] - PART[1]; const ez = PART[10] - PART[3];
    const fx = PART[14] - PART[0]; const fy = PART[15] - PART[1]; const fz = PART[17] - PART[3];
    let nx = ey * fz - ez * fy; let ny = ez * fx - ex * fz; let nz = ex * fy - ey * fx;
    const n2 = nx * nx + ny * ny + nz * nz;
    if (n2 > EPSILON) {
      const len = Math.sqrt(n2);
      const k = (nz < 0 ? -1 : 1) / len;
      const weight = Math.min(pieceArea, len * 0.5);
      N[0] += nx * k * weight; N[1] += ny * k * weight; N[2] += nz * k * weight;
    }
    // the water's flow, by area
    for (let c = 0; c < 3; c++) W[c] += (PART[4 + c] + PART[11 + c] + PART[18 + c]) * 0.33333334 * pieceArea;
    area += pieceArea;
    // the prism from the part up to the surface: each point's depth times the part's area seen
    // from above, a third each (the same |cross| three ways, as the exe computes it)
    const x1 = PART[0]; const y1 = PART[1]; const z1 = PART[2]; const h1 = PART[3];
    const x2 = PART[7]; const y2 = PART[8]; const z2 = PART[9]; const h2 = PART[10];
    const x3 = PART[14]; const y3 = PART[15]; const z3 = PART[16]; const h3 = PART[17];
    const d1 = h1 - z1; const d2 = h2 - z2; const d3 = h3 - z3;
    const v3 = (Math.abs((x1 - x3) * (y3 - y2) - (y1 - y3) * (x3 - x2)) * d3) / 6;
    const v1 = (Math.abs((y1 - y3) * (x2 - x1) - (x1 - x3) * (y2 - y1)) * d1) / 6;
    const v2 = (Math.abs((x3 - x2) * (y2 - y1) - (y3 - y2) * (x2 - x1)) * d2) / 6;
    const v = v1 + v2 + v3;
    if (!(v > EPSILON)) return;
    const inv = 1 / v;
    // the prism's centre, relative to the Hydrodynamic Center (its height as the exe has it:
    // it does not matter, the force being vertical)
    const cx = ((v1 * x1 + v2 * x2 + v3 * x3) * inv + x1 + x2 + x3) * 0.25 - H[0];
    const cy = ((v1 * y1 + v2 * y2 + v3 * y3) * inv + y1 + y2 + y3) * 0.25 - H[1];
    const cz = (((d1 + z2 + d2) * v2 + h1 * v1 + (d1 + z3 + d2 + d3) * v3) * inv + z1 + z2 + z3) * 0.25 - H[2];
    const s = v * sign;
    volume += s;
    const k = -s * rho;
    const gx = k * g[0]; const gy = k * g[1]; const gz = k * g[2];
    F[0] += gx; F[1] += gy; F[2] += gz;
    T[0] += gz * cy - gy * cz; T[1] += gx * cz - gz * cx; T[2] += gy * cx - gx * cy;
  };

  for (let t = 0; t < hull.nt; t++) {
    const a = tris[t * 3]; const b = tris[t * 3 + 1]; const c = tris[t * 3 + 2];
    const under = below[a] + below[b] + below[c];
    if (!under) continue;
    // a face looking down is pushed up, one looking up is pushed down
    const n0 = normals[t * 3]; const n1 = normals[t * 3 + 1]; const n2 = normals[t * 3 + 2];
    const sign = R[6] * n0 + R[7] * n1 + R[8] * n2 < 0 ? 1 : -1;
    if (under === 3) {
      load(hull, a, 0); load(hull, b, 1); load(hull, c, 2);
      part(areas[t], sign);
      continue;
    }
    // cut at the water line: the vertex alone on its side (shared by the two crossing edges) and
    // the two crossing points, then the other two vertices (edges: 1 = ab, 2 = bc, 3 = ca)
    const e1 = triEdges[t * 3]; const e2 = triEdges[t * 3 + 1]; const e3 = triEdges[t * 3 + 2];
    let p13 = a; let p15 = c; let p17 = -1 - e3; let p18 = -1 - e2; let p19 = b;
    if (cross[e1]) {
      p13 = b; p15 = a; p17 = -1 - e1; p18 = -1 - e3; p19 = c;
      if (!cross[e3]) { p13 = c; p15 = b; p17 = -1 - e2; p18 = -1 - e1; p19 = a; }
    }
    if (below[p15]) { load(hull, p15, 0); load(hull, p17, 1); load(hull, p18, 2); part(partArea(), sign); }
    if (below[p13]) { load(hull, p13, 0); load(hull, p18, 1); load(hull, p17, 2); part(partArea(), sign); }
    if (below[p19]) { load(hull, p19, 0); load(hull, p18, 1); load(hull, p13, 2); part(partArea(), sign); }
  }
  const nl = N[0] * N[0] + N[1] * N[1] + N[2] * N[2];
  if (nl <= EPSILON) { N[0] = 0; N[1] = 0; N[2] = 1; } else {
    const k = 1 / Math.sqrt(nl);
    N[0] *= k; N[1] *= k; N[2] *= k;
  }
  if (area > EPSILON) { W[0] /= area; W[1] /= area; W[2] /= area; }
  out.volume = volume;
  out.area = area;
}

/** A car in the water: new CarFluids(spec.fluids, surfaces, options), then step(car, h) each
 * physics step and frame(car, dt) each frame. options: { recoverySpeed (mph, ConstantDB Car
 * WaterRecoverySpeed, 25), sprayMesh (the Pfx ChassisEffect's fluids mesh: CarDB Default's
 * Car/Buggy/Buggy_Fluid for every car; the car's own if not given), gravity }. */
export class CarFluids {
  constructor(fluids, surfaces, options = {}) {
    this.spec = fluids;
    this.surfaces = surfaces instanceof WaterSurfaces ? surfaces : new WaterSurfaces(surfaces ?? []);
    this.hull = new Hull(fluids.mesh);
    this.sprayHull = new Hull(options.sprayMesh ?? fluids.mesh);
    this.gravity = options.gravity ?? [0, 0, -19.612];
    this.recoverySpeed = (options.recoverySpeed ?? 25) * MPH;
    // what the last step found
    this.buoyancy = { force: [0, 0, 0], torque: [0, 0, 0], normal: [0, 0, 1], flow: [0, 0, 0], volume: 0, area: 0 };
    this.force = [0, 0, 0];           // everything the water put on the car (world axes, N and N m)
    this.torque = [0, 0, 0];
    this.submerged = 0;               // m^3 of the hull under the water (+0x64)
    this.wetted = 0;                  // m^2 of it touching the water (+0x68)
    this.inWater = false;             // any hull vertex under the water (+0x60)
    this.minDepth = FLT_MAX;          // the lowest vertex's height over the water (+0x6c)
    this.normal = this.buoyancy.normal;
    this.flow = this.buoyancy.flow;
    this.intoWater = 0;               // the car's speed along the water's normal, relative to its flow
    this.linVelFactor = 1;
    // the chassis' own state
    this.flipTime = 0;                // upside down in the water (+0x130)
    this.dryAirTime = 0;              // no wheel down and out of the water (+0x134)
    this.lastVolume = FLT_MAX;        // the submerged volume at the last frame (+0x198)
    this.bigSplash = false;           // hit the water hard since the last frame (+0x138)
    this.flags = 0;                   // the flags of the last surface the car was over (car +0x9d4)
    this.sprayDue = 0;                // the spray's count of particles due
    this.wakeTrail = new WakeTrail(fluids.wake);
  }

  /** Under water at all (the chassis treats the car as in the water: no airborne control). */
  get wet() { return this.submerged > 0; }

  /** Upside down in the water: the chassis rolls it back over instead of its stability, water
   * power slide and steering (0x140056800). */
  get flipping() { return this.flipTime > 0; }

  /** One physics step (0x140056800's water parts): the forces, from the car's state at the start
   * of the step (car.P, R, V, W as CarPhysics reads them). They are added to car.F and car.T when
   * the car has them (call it in CarPhysics.beforeStep before its forces are applied), and kept
   * in this.force / this.torque. */
  step(car, h) {
    const s = this.spec;
    const { P, R, V, W } = car;
    const com = car.com;
    const O = [
      P[0] - (R[0] * com[0] + R[1] * com[1] + R[2] * com[2]),
      P[1] - (R[3] * com[0] + R[4] * com[1] + R[5] * com[2]),
      P[2] - (R[6] * com[0] + R[7] * com[1] + R[8] * com[2]),
    ];
    const mass = car.mass;
    // the share of the car's speed the skin friction and the damping see (0x140056f00)
    const mph = Math.hypot(V[0], V[1], V[2]) * TO_MPH;
    const lv = s.linVel;
    let f = lv.factor0;
    if (lv.speed0 < mph) {
      f = lv.factor1;
      if (mph < lv.speed1) {
        const t = (mph - lv.speed0) / (lv.speed1 - lv.speed0);
        f = (1 - t) * lv.factor0 + lv.factor1 * t;
      }
    }
    this.linVelFactor = f;
    // the hull in the water; the buoyancy about the Hydrodynamic Center (the model's frame)
    const hull = this.hull;
    hull.place(O, R, this.surfaces);
    const hc = s.hydroCenter;
    const H = [
      O[0] + R[0] * hc[0] + R[1] * hc[1] + R[2] * hc[2],
      O[1] + R[3] * hc[0] + R[4] * hc[1] + R[5] * hc[2],
      O[2] + R[6] * hc[0] + R[7] * hc[1] + R[8] * hc[2],
    ];
    const b = this.buoyancy;
    buoyancy(hull, R, H, s.buoyancyDensity, this.gravity, b);
    this.submerged = b.volume;
    this.wetted = b.area;
    this.inWater = hull.inWater;
    this.minDepth = hull.minDepth;
    const F = this.force; const T = this.torque;
    for (let i = 0; i < 3; i++) { F[i] = b.force[i]; T[i] = b.torque[i]; }
    const N = b.normal; const Wf = b.flow;
    this.intoWater = 0;
    if (b.area > EPSILON) {
      // skin friction: 0.5 x Water Drag Density x wetted area x |u| u, split along the car's
      // forward axis (Long Skin Friction Coeff) and across it (Lat)
      const ux = V[0] * f - Wf[0]; const uy = V[1] * f - Wf[1]; const uz = V[2] * f - Wf[2];
      const speed = -Math.hypot(ux, uy, uz);
      const Y0 = R[1]; const Y1 = R[4]; const Y2 = R[7];
      const along = speed * ux * Y0 + speed * uy * Y1 + speed * uz * Y2;
      const k = b.area * 0.5 * s.dragDensity;
      const lat = s.latSkin; const lng = s.longSkin;
      F[0] += ((speed * ux - Y0 * along) * lat + Y0 * along * lng) * k;
      F[1] += ((speed * uy - Y1 * along) * lat + Y1 * along * lng) * k;
      F[2] += ((speed * uz - Y2 * along) * lat + Y2 * along * lng) * k;
      // damping: sinking (relative to the water's fall), pushed up the water's normal
      const sink = V[2] * f - Math.min(Wf[2], 0);
      if (sink < 0) {
        const d = sink * sink * s.dampingCoeff * mass;
        F[0] += N[0] * d; F[1] += N[1] * d; F[2] += N[2] * d;
      }
      // all of it under: twice the buoyancy again
      if (hull.volume * 0.99 <= b.volume) {
        F[0] += 2 * b.force[0]; F[1] += 2 * b.force[1]; F[2] += 2 * b.force[2];
      }
      // the water may stop the car going in, in one step, but not throw it back out
      const push = F[0] * N[0] + F[1] * N[1] + F[2] * N[2];
      const into = (V[0] - Wf[0]) * N[0] + (V[1] - Wf[1]) * N[1] + (V[2] - Wf[2]) * N[2];
      this.intoWater = into;
      if (push > 0 && into < 0) {
        const dv = (push / mass) * h;
        if (dv > 10 && -into < dv) {
          const k2 = -into / dv;
          for (let i = 0; i < 3; i++) { F[i] *= k2; T[i] *= k2; }
        }
      }
      // hit the water faster than Big Splash Threshold (m/s): a big splash this frame
      if (b.volume > 0 && into < -s.bigSplashThreshold) this.bigSplash = true;
    }
    // the chassis' parts that work in the water only; none while crashed or spun (0x140056800)
    if (!car.crashed && !car.yawLock) {
      this.#lift(car, F, T);
      if (!this.flipping) this.#powerSlide(car, F);
      else this.#flip(car, T);
    }
    if (Array.isArray(car.F) && Array.isArray(car.T)) {
      for (let i = 0; i < 3; i++) { car.F[i] += F[i]; car.T[i] += T[i]; }
    }
    return this;
  }

  /** 0x1400576c0: in the water, Air Density x Aero Lift x |u|^2 / 2 (Aero Lift < 0: down) across
   * the car's motion relative to the water, at the Aerodynamic Center (from the centre of mass). */
  #lift(car, F, T) {
    if (!(this.submerged > 0)) return;
    const s = this.spec;
    const Wf = this.flow;
    const ux = car.V[0] - Wf[0]; const uy = car.V[1] - Wf[1]; const uz = car.V[2] - Wf[2];
    // (u x Z) x u: square to the motion, up
    const ax = uy; const ay = -ux;
    const bx = ay * uz; const by = -ax * uz; const bz = ax * uy - ay * ux;
    const l2 = bx * bx + by * by + bz * bz;
    if (!(l2 > EPSILON)) return;
    const k = ((ux * ux + uy * uy + uz * uz) * s.airDensity * 0.5 * s.aeroLift) / Math.sqrt(l2);
    const lx = bx * k; const ly = by * k; const lz = bz * k;
    F[0] += lx; F[1] += ly; F[2] += lz;
    const R = car.R; const c = s.aeroCenter;
    const rx = R[0] * c[0] + R[1] * c[1] + R[2] * c[2];
    const ry = R[3] * c[0] + R[4] * c[1] + R[5] * c[2];
    const rz = R[6] * c[0] + R[7] * c[1] + R[8] * c[2];
    T[0] += ry * lz - rz * ly; T[1] += rz * lx - rx * lz; T[2] += rx * ly - ry * lx;
  }

  /** 0x140058150: in the water, the car's path along the surface pulled towards where it points,
   * by Water Power Slide Coeff x mass (0 for every car in CarDB). */
  #powerSlide(car, F) {
    const coeff = this.spec.powerSlideCoeff;
    if (!(this.submerged > 0) || !coeff) return;
    const N = this.normal; const V = car.V; const R = car.R;
    const vn = N[0] * V[0] + N[1] * V[1] + N[2] * V[2];
    const tx = V[0] - N[0] * vn; const ty = V[1] - N[1] * vn; const tz = V[2] - N[2] * vn;
    const yn = N[0] * R[1] + N[1] * R[4] + N[2] * R[7];
    let yx = R[1] - N[0] * yn; let yy = R[4] - N[1] * yn; let yz = R[7] - N[2] * yn;
    const yl = Math.hypot(yx, yy, yz);
    if (yl > 0) { yx /= yl; yy /= yl; yz /= yl; }
    const speed = Math.hypot(tx, ty, tz);
    const k = coeff * car.mass;
    F[0] += (yx * speed - tx) * k; F[1] += (yy * speed - ty) * k; F[2] += (yz * speed - tz) * k;
  }

  /** 0x140057a80: upside down in the water for longer than the delay, rolled about its forward
   * axis at |up.z - 0.5| x (time + 1 - delay) x 360 degrees a second squared, towards upright. */
  #flip(car, T) {
    const { delay, rate } = this.spec.flip;
    if (!(delay < this.flipTime)) return;
    const R = car.R;
    let a = Math.abs(R[8] - 0.5) * (this.flipTime + 1 - delay) * rate * DEG;
    if (R[6] < 0) a = -a;
    // the torque for that angular acceleration about the car's Y axis: I_yy a Y
    const k = a * car.inertia[1];
    T[0] += R[1] * k; T[1] += R[4] * k; T[2] += R[7] * k;
  }

  /** Once a frame, after the physics (the chassis' tick 0x1400562f0 and the car's water recovery
   * 0x14002ad60): its timers, and what the frame's effects and sounds are. options: { audible:
   * the car's sounds are on (car +0xbea), ghost: put back less than 3 s ago (no recovery) }.
   * Returns { splash: { event 'Water/Splash', intensity 0..1 } | null, bigSplash: { effect,
   * event 'Water/BigSplash', matrix } | null, recover, lavaBurn, surface, wake }. */
  frame(car, dt, options = {}) {
    const s = this.spec;
    const P = car.P; const R = car.R; const V = car.V;
    // the flags of the surface under the car's box centre (FUN_140028f70 via 0x140267ea0)
    const under = this.surfaces.under(P[0], P[1], P[2]);
    if (under) this.flags = under.flags;
    // the chassis' timers (0x1400562f0)
    this.flipTime = R[8] < 0.5 && this.submerged > 0 ? this.flipTime + dt : 0;
    this.dryAirTime = !car.collided && car.contacts === 0 && this.submerged === 0 ? this.dryAirTime + dt : 0;
    const events = { splash: null, bigSplash: null, recover: false, lavaBurn: false, surface: under, wake: null };
    // the splash sound: the submerged volume past Bounce Threshold (m^3), louder the faster the
    // car goes into the water (2 m/s silent .. 10 m/s full)
    if (options.audible !== false && s.bounceThreshold > this.lastVolume && this.submerged >= s.bounceThreshold) {
      const N = this.normal;
      const i = Math.min(1, Math.max(0, (-(V[0] * N[0] + V[1] * N[1] + V[2] * N[2]) / 10 - 0.2) * 1.25));
      if (i > 0) events.splash = { event: 'Water/Splash', intensity: i };
    }
    this.lastVolume = this.submerged;
    // the big splash: Pfx Big Splash (Lava Splash over lava) at the car's origin, facing the way
    // it moves along the ground, and the Water/BigSplash sound
    if (this.bigSplash) {
      events.bigSplash = {
        effect: this.flags & LAVA ? s.pfx.lavaSplash : s.pfx.bigSplash,
        event: 'Water/BigSplash',
        matrix: splashMatrix(car),
      };
      this.bigSplash = false;
    }
    // the water recovery: in the water, no wheel down, slower than WaterRecoverySpeed; over lava
    // the car also catches fire (CarEffectDB LavaBurn)
    if (this.inWater && car.contacts === 0 && !options.ghost) {
      if (Math.hypot(V[0], V[1], V[2]) < this.recoverySpeed) events.recover = true;
      if (this.flags & LAVA) events.lavaBurn = true;
    }
    events.wake = this.wakeTrail.update(dt, this.wake(car));
    return events;
  }

  /** The wake's newest point (0x140056c70): at Wake Position, moving along the ground; the
   * stronger the faster (1 .. 10 m/s) and the nearer the hull's lowest point to the water (2 m
   * above .. at it). Its width, speed and life grow with that magnitude. */
  wake(car) {
    const s = this.spec;
    const R = car.R; const P = car.P; const W = car.W; const V = car.V; const com = car.com;
    const wp = s.wake.position;
    const O = [0, 1, 2].map((i) => P[i] - (R[i * 3] * com[0] + R[i * 3 + 1] * com[1] + R[i * 3 + 2] * com[2]));
    const p = [0, 1, 2].map((i) => O[i] + R[i * 3] * wp[0] + R[i * 3 + 1] * wp[1] + R[i * 3 + 2] * wp[2]);
    // the point's speed along the ground (the exe takes its lever from the model's origin)
    const rx = p[0] - O[0]; const ry = p[1] - O[1]; const rz = p[2] - O[2];
    let vx = W[1] * rz - W[2] * ry + V[0];
    let vy = W[2] * rx - W[0] * rz + V[1];
    const speed = Math.hypot(vx, vy);
    if (speed > 0) { vx /= speed; vy /= speed; }
    const near = Math.min(1, Math.max(0, 1 - this.minDepth * 0.5));
    const fast = Math.min(1, Math.max(0, (speed - 1) / 9));
    const m = near * fast;
    return {
      position: p, direction: [vx, vy], magnitude: m,
      lifetime: 2 * m, fade: m, width: 12 * m, speed: 10 * m + 0.1,
      rangeStart: s.wake.rangeStart, rangeDecay: s.wake.rangeDecay,
    };
  }

  /** The spray along the water line (VuPfxEmitCarChassis 0x1401b41e0) for this frame: particles
   * to add to Car/Spray's pattern, in pfx.js's particle fields (game axes), or [] when none.
   * emitter: sprayEmitter(Car/Spray's "Emit Car Chassis01" properties); camera: the camera's
   * position, the spray only spawning within the emitter's Spawn Distance of it. */
  spray(car, dt, emitter, camera = null) {
    const out = [];
    if (!(dt > EPSILON) || !(this.flags & WATER)) return out;
    const R = car.R; const P = car.P; const V = car.V; const com = car.com;
    const O = [0, 1, 2].map((i) => P[i] - (R[i * 3] * com[0] + R[i * 3 + 1] * com[1] + R[i * 3 + 2] * com[2]));
    if (camera) {
      const dx = camera[0] - O[0]; const dy = camera[1] - O[1]; const dz = camera[2] - O[2];
      if (!(dx * dx + dy * dy + dz * dz < emitter.distance * emitter.distance)) return out;
    }
    const hull = this.sprayHull;
    hull.place(O, R, this.surfaces);
    if (!hull.inWater) return out;
    // the water line: for each face looking out (from the model's origin) and forward (along
    // the car's motion) that the surface cuts, the piece of the line across it, weighted by its
    // length and the car's speed through the water there
    const lines = [];
    let weight = 0; let length = 0;
    const { tris, triEdges, normals, centroids, cross, ep, ew } = hull;
    for (let t = 0; t < hull.nt && lines.length < 128; t++) {
      const n0 = normals[t * 3]; const n1 = normals[t * 3 + 1]; const n2 = normals[t * 3 + 2];
      if (!(n0 * centroids[t * 3] + n1 * centroids[t * 3 + 1] + n2 * centroids[t * 3 + 2] > 0)) continue;
      const nx = R[0] * n0 + R[1] * n1 + R[2] * n2;
      const ny = R[3] * n0 + R[4] * n1 + R[5] * n2;
      const nz = R[6] * n0 + R[7] * n1 + R[8] * n2;
      if (!(nx * V[0] + ny * V[1] + nz * V[2] > 0)) continue;
      const e1 = triEdges[t * 3]; const e2 = triEdges[t * 3 + 1]; const e3 = triEdges[t * 3 + 2];
      if (!cross[e1] && !cross[e2] && !cross[e3]) continue;
      let a; let b;
      if (!cross[e1]) { a = e2; b = e3; } else { a = e1; b = cross[e2] ? e2 : e3; }
      const rx = V[0] - (ew[a * 3] + ew[b * 3]) * 0.5;
      const ry = V[1] - (ew[a * 3 + 1] + ew[b * 3 + 1]) * 0.5;
      const rz = V[2] - (ew[a * 3 + 2] + ew[b * 3 + 2]) * 0.5;
      const len = Math.hypot(ep[b * 3] - ep[a * 3], ep[b * 3 + 1] - ep[a * 3 + 1], ep[b * 3 + 2] - ep[a * 3 + 2]);
      const w = Math.hypot(rx, ry, rz) * len;
      lines.push({ a, b, n: [nx, ny, nz], w });
      weight += w; length += len;
    }
    if (!(weight !== 0)) return out;
    const speed = weight / length;
    if (!(emitter.minSpeed <= speed)) return out;
    const rate = Math.min(1, Math.max(0, (speed - emitter.minSpeed) / (emitter.maxSpeed - emitter.minSpeed))) * emitter.maxRate;
    this.sprayDue += rate * dt;
    const carSpeed = Math.sqrt(Math.hypot(V[0], V[1], V[2]));
    while (this.sprayDue > 0) {
      // a point along the line, by weight
      let r = Math.min(Math.random(), 0.9999999) * weight;
      let line = lines[lines.length - 1];
      for (const l of lines) { if (r < l.w) { line = l; break; } r -= l.w; }
      const t = line.w > 0 ? Math.min(r / line.w, 1) : 0;
      const { a, b, n } = line;
      const px = ep[a * 3] + (ep[b * 3] - ep[a * 3]) * t;
      const py = ep[a * 3 + 1] + (ep[b * 3 + 1] - ep[a * 3 + 1]) * t;
      const pz = ep[a * 3 + 2] + (ep[b * 3 + 2] - ep[a * 3 + 2]) * t;
      const wx = ew[a * 3] + (ew[b * 3] - ew[a * 3]) * t;
      const wy = ew[a * 3 + 1] + (ew[b * 3 + 1] - ew[a * 3 + 1]) * t;
      const wz = ew[a * 3 + 2] + (ew[b * 3 + 2] - ew[a * 3 + 2]) * t;
      // flung out along the surface from the face (Lateral Velocity Multiplier) and up it
      // (Vertical), at the root of the car's speed, on top of the car's and the water's motion
      const N = [0, 0, 1];             // flat water (the exe asks the water at the point, 0x140266ec0)
      const nn = n[0] * N[0] + n[1] * N[1] + n[2] * N[2];
      let sx = n[0] - nn * N[0]; let sy = n[1] - nn * N[1]; let sz = n[2] - nn * N[2];
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      const dx = sx * emitter.lateral + emitter.vertical * N[0];
      const dy = sy * emitter.lateral + emitter.vertical * N[1];
      const dz = sz * emitter.lateral + emitter.vertical * N[2];
      out.push({
        age: this.sprayDue / rate,
        life: pick(emitter.life),
        r: emitter.colour[0], g: emitter.colour[1], b: emitter.colour[2], a: emitter.colour[3],
        scale: pick(emitter.scale),
        px, py, pz,
        vx: dx * carSpeed + wx + V[0], vy: dy * carSpeed + wy + V[1], vz: dz * carSpeed + wz + V[2],
        rot: pick(emitter.rotation), spin: pick(emitter.spin), wsz: 1, stretch: pick(emitter.stretch), tu: 0, tv: 0,
      });
      this.sprayDue -= 1;
    }
    return out;
  }

  /** The tyres' splashes (the car effect controller 0x14005da20, WheelDB Water Pfx
   * Car/WheelSplash/Big): on while the water over a water surface (not lava) is between the
   * bottom and the top of the tyre; at the water, under the tyre. wheels: CarPhysics.wheels. */
  wheelSplashes(car) {
    const R = car.R; const P = car.P; const com = car.com;
    const O = [0, 1, 2].map((i) => P[i] - (R[i * 3] * com[0] + R[i * 3 + 1] * com[1] + R[i * 3 + 2] * com[2]));
    return (car.wheels ?? []).map((w) => {
      const r = w.radius * (car.wheelScale ?? 1);
      const hub = [w.hub[0], w.hub[1], w.hub[2] + (w.position ?? 0)];
      const x = O[0] + R[0] * hub[0] + R[1] * hub[1] + R[2] * hub[2];
      const y = O[1] + R[3] * hub[0] + R[4] * hub[1] + R[5] * hub[2];
      const z = O[2] + R[6] * hub[0] + R[7] * hub[1] + R[8] * hub[2];
      const water = this.surfaces.heightAt(x, y, z);
      const on = !!(this.flags & WATER) && z - r < water && z + r > water;
      return { on, position: [x - R[2] * r, y - R[5] * r, water] };
    });
  }
}

/** The big splash's frame (0x14024eae0 as 0x1400562f0 calls it): Y along the car's motion on the
 * ground, Z up, at the car's origin; a 4x4 matrix stored like three.js's (pfx.js). */
function splashMatrix(car) {
  const V = car.V; const R = car.R; const P = car.P; const com = car.com;
  let fx = V[0]; let fy = V[1];
  const l = Math.hypot(fx, fy);
  if (l > 1e-19) { fx /= l; fy /= l; } else { fx = 0; fy = 1; }
  const O = [0, 1, 2].map((i) => P[i] - (R[i * 3] * com[0] + R[i * 3 + 1] * com[1] + R[i * 3 + 2] * com[2]));
  return [fy, -fx, 0, 0, fx, fy, 0, 0, 0, 0, 1, 0, O[0], O[1], O[2], 1];
}

/** VuPfxEmitCarChassis' properties (effects.json Car/Spray "Emit Car Chassis01" Properties) with
 * the constructor's defaults (0x1401b3450), angles in radians and the colour 0..1. */
export function sprayEmitter(p = {}) {
  const v = (name, d) => (p[name] === undefined ? d : p[name]);
  const c = { R: 255, G: 255, B: 255, A: 255, ...(p['Diffuse Color'] ?? {}) };
  return {
    life: [v('Min Lifespan', 1), v('Max Lifespan', 1)],
    scale: [v('Min Scale', 1), v('Max Scale', 1)],
    rotation: [v('Min Rotation', 0) * DEG, v('Max Rotation', 0) * DEG],
    spin: [v('Min Angular Velocity', 0) * DEG, v('Max Angular Velocity', 0) * DEG],
    minSpeed: v('Min Spawn Car Speed', 0),
    maxSpeed: v('Max Spawn Car Speed', 40),
    maxRate: v('Max Spawn Per Second', 100),
    colour: [c.R / 255, c.G / 255, c.B / 255, c.A / 255],
    lateral: v('Lateral Velocity Multiplier', 1),
    vertical: v('Vertical Velocity Multiplier', 1),
    stretch: [v('Min Directional Stretch', 0), v('Max Directional Stretch', 0)],
    distance: v('Spawn Distance', 200),
  };
}

const pick = (range) => range[0] + (range[1] - range[0]) * Math.random();

/** A car's wake (VuWaterFlatWakeWave, 0x1402a80d0): a chain of segments, a new one every 0.5 s
 * (0x140056b20). A segment runs from where it started (its tail, ageing) to the car (its head)
 * until the next one starts; then both ends age and it goes when both are older than their
 * lifetime (0x1402a7740). It only draws foam: the game's wake does not move the water, so no car
 * rides it (its height query returns at once, 0x1402a81d0). */
class WakeTrail {
  constructor(spec) {
    this.spec = spec;
    this.segments = [];
    this.current = null;
  }

  update(dt, node) {
    for (const g of this.segments) { g.head.age += dt; g.tail.age += dt; }
    this.segments = this.segments.filter((g) => g === this.current || !(g.head.age > g.head.lifetime && g.tail.age > g.tail.lifetime));
    if (this.current) {
      this.current.head = { ...node, age: 0 };
      if (this.current.tail.age > 0.5) this.current = null;
    }
    if (!this.current) {
      this.current = { tail: { ...node, age: 0 }, head: { ...node, age: 0 } };
      this.segments.push(this.current);
    }
    return { node, segments: this.segments };
  }
}

/** The foam a wake segment puts on the water at (x, y), 0..1 (0x1402a81d0): between its two ends,
 * within its width, once its front (moving out at its speed) has got there, fading at its end. */
export function wakeFoam(segment, x, y) {
  const a = segment.tail; const b = segment.head;
  const fb = (x - b.position[0]) * b.direction[0] + (y - b.position[1]) * b.direction[1];
  const fa = (x - a.position[0]) * a.direction[0] + (y - a.position[1]) * a.direction[1];
  if (!(fa * fb < 0)) return 0;
  const t = fa / (fa - fb); const s = 1 - t;
  const width = s * a.width + t * b.width;
  const dx = x - (a.position[0] * s + b.position[0] * t);
  const dy = y - (a.position[1] * s + b.position[1] * t);
  const r = Math.hypot(dx, dy);
  if (!(r < width)) return 0;
  const age = s * a.age + t * b.age;
  const start = a.rangeStart;
  if (!(age - Math.max(0, r - start * width) / (s * a.speed + t * b.speed) > 0)) return 0;
  const life = s * a.lifetime + t * b.lifetime;
  if (!(age < life)) return 0;
  const u = r / width;
  let k = 0.25;
  if (u < start) k = 1 - u / start + (u / start) * 0.25;
  if (a.rangeDecay < u) k *= (1 - u) / (1 - a.rangeDecay);
  return Math.min(1, (life - age) / (s * a.fade + t * b.fade)) * k;
}

/** The body's state as CarPhysics reads it (for calling step() outside beforeStep): centre of
 * mass P, rotation R (row-major, columns = the car's axes), V, W, from its Ammo body. */
export function readBody(body, out = { P: [0, 0, 0], R: new Array(9), V: [0, 0, 0], W: [0, 0, 0] }) {
  const t = body.getWorldTransform();
  const o = t.getOrigin(); const q = t.getRotation();
  out.P[0] = o.x(); out.P[1] = o.y(); out.P[2] = o.z();
  const x = q.x(); const y = q.y(); const z = q.z(); const w = q.w();
  const R = out.R;
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
  R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
  R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
  const v = body.getLinearVelocity(); const a = body.getAngularVelocity();
  out.V[0] = v.x(); out.V[1] = v.y(); out.V[2] = v.z();
  out.W[0] = a.x(); out.W[1] = a.y(); out.W[2] = a.z();
  return out;
}

/** A level's directional waves (VuDirectionalWaveEntity, its wave 0x1403076d0) as a waves() for
 * WaterSurfaces: a swell of Max Height rolling along the rectangle's own Y axis at Speed (m/s), a
 * crest every Period metres, faded out with a half cosine beyond the Lateral / Longitudinal Decay
 * Ratio of the half width / half length. list: [{ center [x, y], angle (degrees about Z), size [x,
 * y] (the entity's Scale: the whole rectangle), maxHeight, speed, period, lateralDecay,
 * longitudinalDecay (0..1) }]; clock() the wave's time (s). Not exported by the web version yet:
 * BeachB's is 2 m high, 200 m long, 20 m/s (CaveA 0.5 m, JungleA 0.3 m, VillageA 0.9 m). */
export function directionalWaves(list, clock) {
  const waves = list.map((w) => {
    const a = (w.angle ?? 0) * DEG;
    return { ...w, c: Math.cos(a), s: Math.sin(a), hx: w.size[0] / 2, hy: w.size[1] / 2 };
  });
  const fade = (u, d) => (u > d ? (Math.cos(((u - d) / (1 - d)) * Math.PI) + 1) * 0.5 : 1);
  return (x, y, out) => {
    const t = clock();
    for (const w of waves) {
      const dx = x - w.center[0]; const dy = y - w.center[1];
      const lx = (dx * w.c + dy * w.s) / w.hx;
      const ly = (-dx * w.s + dy * w.c) / w.hy;
      if (!(Math.max(Math.abs(lx), Math.abs(ly)) < 1)) continue;
      const phase = 2 * Math.PI * ((ly * w.hy) / w.period - (t * w.speed) / w.period);
      const k = w.maxHeight * fade(Math.abs(lx), w.lateralDecay) * fade(Math.abs(ly), w.longitudinalDecay);
      out[0] += Math.sin(phase) * k;
      out[3] += -2 * Math.PI * (w.speed / w.period) * Math.cos(phase) * k;
    }
  };
}

/** The web water's ocean waves (water.js's vertex shader, mirrored) as a waves() for
 * WaterSurfaces: their height and how fast it rises, at the water's clock. The game's cars ride
 * its ocean waves the same way (their heights and rise rate go into the hull's query,
 * 0x140304530); the heights here are water.js's own estimate of the game's. */
export function oceanWaves(uniforms) {
  const areas = uniforms.uArea.value; const frames = uniforms.uAreaFrame.value; const waves = uniforms.uWave.value;
  const per = waves.length / areas.length;
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // per wave, worked out once (the same numbers each call): x, y, height, phase, its angular speed
  // sqrt(g |k|) (this runs for every hull vertex of every car each physics step)
  let table = null;
  let tableG = NaN;
  const build = (g) => {
    table = new Float64Array(waves.length * 5);
    waves.forEach((w, k) => table.set([w.x, w.y, w.z, w.w, Math.sqrt(g * Math.hypot(w.x, w.y))], k * 5));
    tableG = g;
  };
  return (x, y, out) => {
    const time = uniforms.uTime.value; const g = uniforms.uGravity.value;
    if (g !== tableG) build(g);
    let hsum = 0; let vsum = 0;
    for (let i = 0; i < areas.length; i++) {
      const A = areas[i]; const Fr = frames[i];
      const dx = x - A.x; const dy = y - A.y;
      const qx = dx * Fr.x + dy * Fr.y; const qy = -dx * Fr.y + dy * Fr.x;
      const ex = A.z - Math.abs(qx); const ey = A.w - Math.abs(qy);
      if (ex <= 0 || ey <= 0) continue;
      const fade = smooth(0, Math.max(Fr.z * A.z, 0.001), ex) * smooth(0, Math.max(Fr.w * A.w, 0.001), ey);
      let hs = 0; let vs = 0;
      for (let j = 0, o = i * per * 5; j < per; j++, o += 5) {
        const omega = table[o + 4];
        const phase = table[o] * qx + table[o + 1] * qy - omega * time + table[o + 3];
        hs += table[o + 2] * Math.cos(phase);
        vs += table[o + 2] * omega * Math.sin(phase);
      }
      hsum += fade * hs; vsum += fade * vs;
    }
    out[0] += hsum; out[3] += vsum;
  };
}
