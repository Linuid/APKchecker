// A track's static collision (tracks/<id>.col, made from the game's collision meshes by
// 9_web_assets.py): one triangle mesh in the game's own axes (X right, Y forward, Z up), each
// triangle with its surface (Rock, Sand, Ice ...). The physics runs in these axes, as the game's.
//
// Rays (the cars' suspension) are cast here against a bounding volume hierarchy of the triangles,
// which gives the triangle hit and so its surface.

const LEAF = 6;                      // triangles per leaf

export class CollisionMesh {
  /** Loads tracks/<id>.col: 'BBRC', u32 version, u32 vertices, u32 triangles, then f32 xyz per
   * vertex, u32 indices, u8 surface per triangle; version 2 then u8 real edges per triangle (bit 0
   * a-b, bit 1 b-c, bit 2 c-a: the game's collision meshes' edge flags, for world.js's contacts). */
  static async load(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const buffer = await response.arrayBuffer();
    const head = new DataView(buffer, 0, 16);
    const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
    if (magic !== 'BBRC') throw new Error(`${url} is not a collision mesh`);
    const version = head.getUint32(4, true);
    const vertexCount = head.getUint32(8, true);
    const triangleCount = head.getUint32(12, true);
    let offset = 16;
    const vertices = new Float32Array(buffer, offset, vertexCount * 3);
    offset += vertexCount * 12;
    const indices = new Uint32Array(buffer, offset, triangleCount * 3);
    offset += triangleCount * 12;
    const surfaces = new Uint8Array(buffer, offset, triangleCount);
    offset += triangleCount;
    const edges = version >= 2 ? new Uint8Array(buffer, offset, triangleCount) : null;
    return new CollisionMesh(vertices, indices, surfaces, edges);
  }

  constructor(vertices, indices, surfaces, edges = null) {
    this.vertices = vertices;
    this.indices = indices;
    this.surfaces = surfaces;
    this.edges = edges;                    // each triangle's real edges, or null (an old file)
    this.count = surfaces.length;
    this.lowest = Infinity;                // the lowest point (Z)
    for (let i = 2; i < vertices.length; i += 3) this.lowest = Math.min(this.lowest, vertices[i]);
    this.#build();
  }

  #build() {
    const n = this.count;
    const V = this.vertices;
    const I = this.indices;
    // each triangle's bounds and centre
    this.boxes = new Float32Array(n * 6);
    const centres = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) {
      for (let c = 0; c < 3; c++) {
        const a = V[I[t * 3] * 3 + c];
        const b = V[I[t * 3 + 1] * 3 + c];
        const d = V[I[t * 3 + 2] * 3 + c];
        this.boxes[t * 6 + c] = Math.min(a, b, d);
        this.boxes[t * 6 + 3 + c] = Math.max(a, b, d);
        centres[t * 3 + c] = (a + b + d) / 3;
      }
    }
    this.order = new Uint32Array(n);
    for (let t = 0; t < n; t++) this.order[t] = t;
    // nodes: min xyz, max xyz, then (left child, right child) or (first, -count) for leaves
    const nodes = [];
    const build = (start, end) => {
      const node = nodes.length / 8;
      nodes.push(0, 0, 0, 0, 0, 0, 0, 0);
      let x0 = Infinity; let y0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
      for (let k = start; k < end; k++) {
        const b = this.order[k] * 6;
        x0 = Math.min(x0, this.boxes[b]); y0 = Math.min(y0, this.boxes[b + 1]); z0 = Math.min(z0, this.boxes[b + 2]);
        x1 = Math.max(x1, this.boxes[b + 3]); y1 = Math.max(y1, this.boxes[b + 4]); z1 = Math.max(z1, this.boxes[b + 5]);
      }
      const o = node * 8;
      nodes[o] = x0; nodes[o + 1] = y0; nodes[o + 2] = z0; nodes[o + 3] = x1; nodes[o + 4] = y1; nodes[o + 5] = z1;
      if (end - start <= LEAF) {
        nodes[o + 6] = start;
        nodes[o + 7] = -(end - start);
        return node;
      }
      // split the longest side at the median centre
      const axis = x1 - x0 >= y1 - y0 && x1 - x0 >= z1 - z0 ? 0 : y1 - y0 >= z1 - z0 ? 1 : 2;
      const part = this.order.subarray(start, end);
      part.sort((a, b) => centres[a * 3 + axis] - centres[b * 3 + axis]);
      const mid = (start + end) >> 1;
      const left = build(start, mid);
      const right = build(mid, end);
      nodes[o + 6] = left;
      nodes[o + 7] = right;
      return node;
    };
    if (this.count) build(0, this.count);
    this.nodes = new Float32Array(nodes);
  }

  /** The nearest triangle a ray hits within `length`: { t (distance), triangle, surface,
   * normal: [x, y, z] (facing the ray) } or null. Direction must be unit length. frontOnly: only
   * triangles facing the ray count (Bullet's back-face filter, which the missiles' rays use). */
  raycast(ox, oy, oz, dx, dy, dz, length, frontOnly = false) {
    if (!this.count) return null;
    const N = this.nodes;
    const ix = 1 / dx; const iy = 1 / dy; const iz = 1 / dz;
    let best = length;
    let hit = -1;
    const stack = [0];
    while (stack.length) {
      const o = stack.pop() * 8;
      // slab test against the node's bounds
      let t0 = (N[o] - ox) * ix; let t1 = (N[o + 3] - ox) * ix;
      let tmin = Math.min(t0, t1); let tmax = Math.max(t0, t1);
      t0 = (N[o + 1] - oy) * iy; t1 = (N[o + 4] - oy) * iy;
      tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
      t0 = (N[o + 2] - oz) * iz; t1 = (N[o + 5] - oz) * iz;
      tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
      if (tmax < Math.max(tmin, 0) || tmin > best) continue;
      if (N[o + 7] < 0) {
        const first = N[o + 6];
        const count = -N[o + 7];
        for (let k = first; k < first + count; k++) {
          const tri = this.order[k];
          const t = this.#triangle(tri, ox, oy, oz, dx, dy, dz, frontOnly);
          if (t >= 0 && t < best) {
            best = t;
            hit = tri;
          }
        }
      } else {
        stack.push(N[o + 6], N[o + 7]);
      }
    }
    if (hit < 0) return null;
    const normal = this.normal(hit);
    if (normal[0] * dx + normal[1] * dy + normal[2] * dz > 0) {
      normal[0] = -normal[0]; normal[1] = -normal[1]; normal[2] = -normal[2];
    }
    return { t: best, triangle: hit, surface: this.surfaces[hit], normal };
  }

  /** Every triangle whose bounds overlap the box min..max (each once). */
  query(min, max, visit) {
    if (!this.count) return;
    const N = this.nodes;
    const stack = [0];
    while (stack.length) {
      const o = stack.pop() * 8;
      if (N[o] > max[0] || N[o + 3] < min[0] || N[o + 1] > max[1] || N[o + 4] < min[1] || N[o + 2] > max[2] || N[o + 5] < min[2]) continue;
      if (N[o + 7] < 0) {
        const first = N[o + 6];
        const count = -N[o + 7];
        for (let k = first; k < first + count; k++) visit(this.order[k]);
      } else {
        stack.push(N[o + 6], N[o + 7]);
      }
    }
  }

  /** A triangle's three corners: [[x, y, z] x 3]. */
  corners(tri) {
    const V = this.vertices;
    return [0, 1, 2].map((k) => {
      const i = this.indices[tri * 3 + k] * 3;
      return [V[i], V[i + 1], V[i + 2]];
    });
  }

  normal(tri) {
    const V = this.vertices;
    const a = this.indices[tri * 3] * 3;
    const b = this.indices[tri * 3 + 1] * 3;
    const c = this.indices[tri * 3 + 2] * 3;
    const ux = V[b] - V[a]; const uy = V[b + 1] - V[a + 1]; const uz = V[b + 2] - V[a + 2];
    const vx = V[c] - V[a]; const vy = V[c + 1] - V[a + 1]; const vz = V[c + 2] - V[a + 2];
    let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    return [nx, ny, nz];
  }

  /** Möller-Trumbore: the distance along the ray to the triangle, or -1 (also for its back when
   * frontOnly: det is minus the ray's direction along the triangle's normal). */
  #triangle(tri, ox, oy, oz, dx, dy, dz, frontOnly) {
    const V = this.vertices;
    const a = this.indices[tri * 3] * 3;
    const b = this.indices[tri * 3 + 1] * 3;
    const c = this.indices[tri * 3 + 2] * 3;
    const e1x = V[b] - V[a]; const e1y = V[b + 1] - V[a + 1]; const e1z = V[b + 2] - V[a + 2];
    const e2x = V[c] - V[a]; const e2y = V[c + 1] - V[a + 1]; const e2z = V[c + 2] - V[a + 2];
    const px = dy * e2z - dz * e2y; const py = dz * e2x - dx * e2z; const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9 || (frontOnly && det < 0)) return -1;
    const inv = 1 / det;
    const tx = ox - V[a]; const ty = oy - V[a + 1]; const tz = oz - V[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y; const qy = tz * e1x - tx * e1z; const qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) return -1;
    return (e2x * qx + e2y * qy + e2z * qz) * inv;
  }
}
