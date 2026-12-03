// Drawing the particle effects of pfx.js the way the game draws them, in few draw calls.
// - Quads (0x1402ea560 / 0x1402eaa40) and trails (0x1402ebf60 / 0x1402ec260) go into one mesh
//   per layer of the game's render queue: Modulate 12 then Additive 13 above the water, 7 and 8
//   below it, 18 and 19 for the UI. Each pattern's quads are a run of that mesh, rebuilt every
//   frame; the runs are drawn in the game's order (Modulate patterns back to front, by the middle
//   of their particles; Additive ones in any order, here grouped by texture), one draw call per
//   run of the same texture and blend.
//   A quad's colour is texture x particle colour (x the tile texture), alpha-tested with Clip
//   Threshold, fogged when Fog Enabled. Additive adds colour x alpha to the picture, Modulate
//   covers it by alpha. Neither writes depth.
// - Models (0x1402e6f10) are instanced: one InstancedMesh per part of a model, with a colour per
//   instance (particle x effect x fade) multiplying the material's. A model drawn with an alpha
//   under 1 whose material is opaque goes to a see-through copy of the material (the game moves
//   such a model to its translucent layer 12, 0x140276a40).
// Positions come in the game's axes (X right, Y forward, Z up) and are written in the scene's
// (-x, z, y).
import * as THREE from 'three';
import { slide } from '../level-look.js';

const EPSILON = 1.1920929e-7;       // FLT_EPSILON, the game's "nothing"
const OBJECT = 1;                   // Space Object: the particles ride with the effect
const MAX_QUADS = 2048;             // quads a pattern draws at most (0x800)
const MAX_TRAIL = 5461;             // points a trail draws at most (0x1555)
const OPAQUE = 254.5 / 255;         // a model alpha that still packs to 255 draws with its own material
const TRANSLUCENT = 12;             // the game's translucent layer (also Modulate quads above water)
// Where each layer's quads draw among the scene's see-through things: Below Water before the sea
// (water.js draws it at -1), the others after it, after the translucent models of their layer.
const RENDER_ORDER = { 7: -3, 8: -2, 12: 12.5, 13: 13.5, 18: 18.5, 19: 19.5 };
// a quad's corners: position in half sizes, texture coordinates in flipbook frames (v down)
const CORNER_X = [-1, 1, 1, -1];
const CORNER_Y = [-1, -1, 1, 1];
const CORNER_U = [0, 1, 1, 0];
const CORNER_V = [1, 1, 0, 0];

/** The matrix of Euler angles x, y, z (radians; turned about X, then Y, then Z, 0x1402473f0),
 * stored like three.js's (the game's rows are its columns). */
export function eulerMatrix(x, y, z, out) {
  const cx = Math.cos(x), sx = Math.sin(x);
  const cy = Math.cos(y), sy = Math.sin(y);
  const cz = Math.cos(z), sz = Math.sin(z);
  out[0] = cz * cy; out[1] = sz * cy; out[2] = -sy; out[3] = 0;
  out[4] = cz * sx * sy - sz * cx; out[5] = sz * sx * sy + cz * cx; out[6] = cy * sx; out[7] = 0;
  out[8] = cz * cx * sy + sz * sx; out[9] = sz * cx * sy - cz * sx; out[10] = cy * cx; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

const ready = (texture) => texture.userData.ready === true;
const byte = (x) => (x > 0 ? (x < 1 ? (x * 255 + 0.5) | 0 : 255) : 0);
const clamp01 = (x) => (x > 0 ? (x < 1 ? x : 1) : 0);

/** The quads and trails of a PfxWorld: a mesh per layer and a material per look. */
export class QuadLayers {
  constructor(group) {
    this.group = group;
    this.layers = new Map();         // layer id -> Layer
    this.materials = [];             // every look made so far (the layers' material array)
    this.lookIndex = new Map();      // look key -> index in materials
    this.points = new Float64Array(3 * 64);    // a trail's points and sides, reused
    this.sides = new Float64Array(3 * 64);
  }

  begin() {
    for (const layer of this.layers.values()) layer.begin();
  }

  finish() {
    for (const layer of this.layers.values()) layer.finish();
  }

  /** A quad or orbit-quad pattern's particles, newest first (0x1402ea560, 0x1402eaa40). */
  quads(pattern, system, cam) {
    const def = pattern.def;
    const list = pattern.particles;
    if (!list.length || !def.texture || !ready(def.texture) || (def.tile && !ready(def.tile))) return;
    const layer = this.#layer(def.layer);
    const material = this.#look(def.look, () => quadMaterial(def));
    const M = def.space === OBJECT ? system.M : null;
    const [sr, sg, sb, sa] = system.color;
    const [cox, coy] = def.centre;
    const extent = (0.5 + 0.5 * Math.hypot(cox, coy)) * system.scale;
    const [nU, nV] = def.steps;
    const du = 1 / nU;
    const dv = 1 / nV;
    const { ex, ey, ez, fx, fy, fz, rx, ry, rz, ux, uy, uz } = cam;
    const maxStretch = def.maxStretch;
    layer.reserve(layer.quads + Math.min(list.length, MAX_QUADS));
    const pos = layer.positions;
    const col = layer.colours;
    const uv = layer.uvs;
    const first = layer.quads;
    let n = 0;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      let cx = p.px, cy = p.py, cz = p.pz;
      let vx = p.vx, vy = p.vy, vz = p.vz;
      if (M) {
        cx = M[0] * p.px + M[4] * p.py + M[8] * p.pz + M[12];
        cy = M[1] * p.px + M[5] * p.py + M[9] * p.pz + M[13];
        cz = M[2] * p.px + M[6] * p.py + M[10] * p.pz + M[14];
        vx = M[0] * p.vx + M[4] * p.vy + M[8] * p.vz;
        vy = M[1] * p.vx + M[5] * p.vy + M[9] * p.vz;
        vz = M[2] * p.vx + M[6] * p.vy + M[10] * p.vz;
      }
      const e = extent * p.scale;
      if (cx - e < x0) x0 = cx - e;
      if (cy - e < y0) y0 = cy - e;
      if (cz - e < z0) z0 = cz - e;
      if (cx + e > x1) x1 = cx + e;
      if (cy + e > y1) y1 = cy + e;
      if (cz + e > z1) z1 = cz + e;
      if (n === MAX_QUADS) continue;
      // near fade on the view depth: nothing closer than Near Fade Min, faded in up to Max
      const f = ((cx - ex) * fx + (cy - ey) * fy + (cz - ez) * fz - def.nearMin) * def.nearScale;
      if (!(f > 0)) continue;
      const size = p.scale * system.scale;
      const c = Math.cos(p.rot);
      const s = Math.sin(p.rot);
      const Rx = rx * c + ux * s, Ry = ry * c + uy * s, Rz = rz * c + uz * s;
      const Ux = ux * c - rx * s, Uy = uy * c - ry * s, Uz = uz * c - rz * s;
      // the motion across the picture, and its direction
      const along = vx * fx + vy * fy + vz * fz;
      const px = vx - fx * along, py = vy - fy * along, pz = vz - fz * along;
      const l2 = px * px + py * py + pz * pz;
      const k = l2 > EPSILON ? 1 / Math.sqrt(l2) : 1;
      const dx = px * k, dy = py * k, dz = pz * k;
      const r8 = byte(p.r * sr), g8 = byte(p.g * sg), b8 = byte(p.b * sb);
      const a8 = byte(p.a * (f < 1 ? f : 1) * sa);
      const frame = Math.trunc(p.age * def.stepRate);
      const u0 = (frame % nU) / nU;
      const v0 = (Math.trunc(frame / nU) % nV) / nV;
      const tt = p.age % def.tileLoop;
      const tu = tt * def.tileSpeed[0] + p.tu;
      const tv = tt * def.tileSpeed[1] + p.tv;
      let v = (first + n) * 4;
      for (let corner = 0; corner < 4; corner++, v++) {
        const ox = (CORNER_X[corner] + cox) * size;
        const oy = (CORNER_Y[corner] + coy) * size;
        const offx = Rx * ox + Ux * oy, offy = Ry * ox + Uy * oy, offz = Rz * ox + Uz * oy;
        let st = (px * offx + py * offy + pz * offz) * p.stretch;
        st = st < -maxStretch ? -maxStretch : st > maxStretch ? maxStretch : st;
        pos[v * 3] = -(cx + offx + dx * st);
        pos[v * 3 + 1] = cz + (offz + dz * st) * p.wsz;
        pos[v * 3 + 2] = cy + offy + dy * st;
        col[v * 4] = r8; col[v * 4 + 1] = g8; col[v * 4 + 2] = b8; col[v * 4 + 3] = a8;
        const u = u0 + CORNER_U[corner] * du;
        const w = v0 + CORNER_V[corner] * dv;
        uv[v * 4] = u;
        uv[v * 4 + 1] = w;
        uv[v * 4 + 2] = (tu + u) * def.tileScale;
        uv[v * 4 + 3] = (tv + w) * def.tileScale;
      }
      n++;
    }
    if (!n) return;
    layer.run(material, first, n, Math.hypot((x0 + x1) / 2 - ex, (y0 + y1) / 2 - ey, (z0 + z1) / 2 - ez));
    layer.quads += n;
  }

  /** A trail: a strip through its points, newest first, facing the camera (a 2D Trail) or lying
   * along the emitter's X axis (a 3D Ribbon); as wide as each point's size (0x1402ec260). */
  trail(pattern, system, cam) {
    const def = pattern.def;
    const list = pattern.particles;
    const count = Math.min(list.length, MAX_TRAIL);
    if (count < 2 || !ready(def.texture)) return;
    const layer = this.#layer(def.layer);
    const material = this.#look(def.look, () => trailMaterial(def));
    const M = def.space === OBJECT ? system.M : null;
    const [sr, sg, sb, sa] = system.color;
    const { ex, ey, ez } = cam;
    if (this.points.length < count * 3) {
      this.points = new Float64Array(count * 6);
      this.sides = new Float64Array(count * 6);
    }
    const P = this.points;
    const S = this.sides;
    const last = list.length - 1;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < count; i++) {
      const p = list[last - i];
      let x = p.px, y = p.py, z = p.pz;
      if (M) {
        x = M[0] * p.px + M[4] * p.py + M[8] * p.pz + M[12];
        y = M[1] * p.px + M[5] * p.py + M[9] * p.pz + M[13];
        z = M[2] * p.px + M[6] * p.py + M[10] * p.pz + M[14];
      }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      const e = p.scale * 0.5;
      if (x - e < x0) x0 = x - e;
      if (y - e < y0) y0 = y - e;
      if (z - e < z0) z0 = z - e;
      if (x + e > x1) x1 = x + e;
      if (y + e > y1) y1 = y + e;
      if (z + e > z1) z1 = z + e;
    }
    for (let i = 0; i < count; i++) {
      const p = list[last - i];
      const half = p.scale * 0.5;
      let x, y, z;
      if (def.ribbon) {
        x = p.sideX; y = p.sideY; z = p.sideZ;
        if (M) {
          x = M[0] * p.sideX + M[4] * p.sideY + M[8] * p.sideZ;
          y = M[1] * p.sideX + M[5] * p.sideY + M[9] * p.sideZ;
          z = M[2] * p.sideX + M[6] * p.sideY + M[10] * p.sideZ;
        }
        x *= half; y *= half; z *= half;
      } else {
        const a = i === 0 ? 0 : i - 1;
        const b = i === 0 ? 1 : i === count - 1 ? i : i + 1;
        const dx = P[b * 3] - P[a * 3], dy = P[b * 3 + 1] - P[a * 3 + 1], dz = P[b * 3 + 2] - P[a * 3 + 2];
        const tx = P[i * 3] - ex, ty = P[i * 3 + 1] - ey, tz = P[i * 3 + 2] - ez;
        x = dy * tz - dz * ty; y = dz * tx - dx * tz; z = dx * ty - dy * tx;
        const l = Math.hypot(x, y, z);
        const k = l > 0 ? half / l : 0;
        x *= k; y *= k; z *= k;
      }
      S[i * 3] = x; S[i * 3 + 1] = y; S[i * 3 + 2] = z;
    }
    layer.reserve(layer.quads + count - 1);
    const pos = layer.positions;
    const col = layer.colours;
    const uv = layer.uvs;
    const first = layer.quads;
    for (let i = 0; i < count - 1; i++) {
      const v = (first + i) * 4;
      // corners: point i + side, point i - side, point i+1 - side, point i+1 + side
      for (let corner = 0; corner < 4; corner++) {
        const j = corner < 2 ? i : i + 1;
        const sign = corner === 0 || corner === 3 ? 1 : -1;
        const p = list[last - j];
        const x = P[j * 3] + S[j * 3] * sign, y = P[j * 3 + 1] + S[j * 3 + 1] * sign, z = P[j * 3 + 2] + S[j * 3 + 2] * sign;
        const o = v + corner;
        pos[o * 3] = -x; pos[o * 3 + 1] = z; pos[o * 3 + 2] = y;
        col[o * 4] = byte(p.r * sr); col[o * 4 + 1] = byte(p.g * sg); col[o * 4 + 2] = byte(p.b * sb); col[o * 4 + 3] = byte(p.a * sa);
        uv[o * 4] = p.texU; uv[o * 4 + 1] = sign > 0 ? 0 : 1; uv[o * 4 + 2] = 0; uv[o * 4 + 3] = 0;
      }
    }
    layer.run(material, first, count - 1, Math.hypot((x0 + x1) / 2 - ex, (y0 + y1) / 2 - ey, (z0 + z1) / 2 - ez));
    layer.quads += count - 1;
  }

  /** A quad, orbit or trail pattern's layer and material made now (race/warm-up.js: its shader
   * compiled with the race's, not when it first shows). */
  prepare(def) {
    this.#layer(def.layer);
    this.#look(def.look, () => (def.kind === 'trail' ? trailMaterial(def) : quadMaterial(def)));
  }

  #layer(id) {
    let layer = this.layers.get(id);
    if (!layer) {
      layer = new Layer(id, this.materials);
      this.layers.set(id, layer);
      this.group.add(layer.mesh);
    }
    return layer;
  }

  #look(key, make) {
    let index = this.lookIndex.get(key);
    if (index === undefined) {
      index = this.materials.length;
      this.materials.push(make());
      this.lookIndex.set(key, index);
    }
    return index;
  }

  /** Nothing drawn until the next frame's quads. */
  clear() {
    for (const layer of this.layers.values()) {
      layer.begin();
      layer.finish();
    }
  }

  dispose() {
    for (const layer of this.layers.values()) {
      layer.mesh.removeFromParent();
      layer.geometry.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.layers.clear();
  }
}

/** One layer of the render queue: the vertices of its quads (pos, colour bytes, texture and
 * tile coordinates) in the order the patterns drew them, and runs of them in the order the game
 * draws them. */
class Layer {
  constructor(id, materials) {
    this.additive = id === 8 || id === 13 || id === 19;
    this.geometry = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geometry, materials);
    this.mesh.name = `pfx layer ${id}`;
    this.mesh.renderOrder = RENDER_ORDER[id];
    this.mesh.frustumCulled = false;           // its quads move every frame
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.capacity = 0;
    this.quads = 0;
    this.runs = [];                            // { material, first, count, depth, order }, reused
    this.count = 0;                            // runs this frame
    this.order = [];
    this.#allocate(256);
  }

  begin() {
    this.quads = 0;
    this.count = 0;
  }

  reserve(quads) {
    if (quads > this.capacity) this.#allocate(Math.max(quads, this.capacity * 2));
  }

  /** `count` quads from `first` drawn with `material`, `depth` metres from the eye. */
  run(material, first, count, depth) {
    const r = (this.runs[this.count] ??= {});
    r.material = material;
    r.first = first;
    r.count = count;
    r.depth = depth;
    r.order = this.count++;
  }

  /** Puts the runs in the game's order and makes a draw call of each stretch of one material. */
  finish() {
    const order = this.order;
    order.length = 0;
    for (let i = 0; i < this.count; i++) order.push(this.runs[i]);
    order.sort(this.additive ? byMaterial : backToFront);
    const index = this.index;
    const groups = this.geometry.groups;
    let n = 0;
    let g = 0;
    for (const r of order) {
      if (g > 0 && groups[g - 1].materialIndex === r.material) {
        groups[g - 1].count += r.count * 6;
      } else {
        const group = (groups[g++] ??= {});
        group.start = n;
        group.count = r.count * 6;
        group.materialIndex = r.material;
      }
      for (let q = r.first, end = r.first + r.count; q < end; q++) {
        const v = q * 4;
        index[n] = v; index[n + 1] = v + 1; index[n + 2] = v + 2;
        index[n + 3] = v; index[n + 4] = v + 2; index[n + 5] = v + 3;
        n += 6;
      }
    }
    groups.length = g;
    this.mesh.visible = n > 0;
    if (!n) return;
    const a = this.geometry.attributes;
    upload(a.position, this.quads * 12);
    upload(a.pfxColor, this.quads * 16);
    upload(a.pfxUv, this.quads * 16);
    upload(this.geometry.index, n);
  }

  #allocate(capacity) {
    const positions = new Float32Array(capacity * 12);
    const colours = new Uint8Array(capacity * 16);
    const uvs = new Float32Array(capacity * 16);
    if (this.positions) {                      // growing mid-frame: keep what is written
      positions.set(this.positions.subarray(0, this.quads * 12));
      colours.set(this.colours.subarray(0, this.quads * 16));
      uvs.set(this.uvs.subarray(0, this.quads * 16));
    }
    this.positions = positions;
    this.colours = colours;
    this.uvs = uvs;
    this.index = new Uint32Array(capacity * 6);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pfxColor', new THREE.BufferAttribute(colours, 4, true).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pfxUv', new THREE.BufferAttribute(uvs, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage));
    this.capacity = capacity;
  }
}

const backToFront = (a, b) => b.depth - a.depth || a.order - b.order;
const byMaterial = (a, b) => a.material - b.material || a.order - b.order;

function upload(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count);
  attribute.needsUpdate = true;
}

const QUAD_VERTEX = /* glsl */ `
attribute vec4 pfxColor;
attribute vec4 pfxUv;
varying vec4 vColor;
varying vec4 vUv;
#include <fog_pars_vertex>
void main() {
  vColor = pfxColor;
  vUv = pfxUv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

// Pfx/Quad/*: texture x colour, x the tile texture (PFX_TILE); dropped where its alpha is under
// Clip Threshold (PFX_CLIP); fogged when the pattern says so.
const QUAD_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D tileMap;
uniform float clipThreshold;
varying vec4 vColor;
varying vec4 vUv;
#include <fog_pars_fragment>
void main() {
  vec4 c = texture2D(map, vUv.xy) * vColor;
#ifdef PFX_TILE
  c *= texture2D(tileMap, vUv.zw);
#endif
#ifdef PFX_CLIP
  if (c.a - clipThreshold < 0.0) discard;
#endif
  gl_FragColor = c;
  #include <fog_fragment>
}
`;

function pfxMaterial(name, blend, fog, defines, uniforms) {
  return new THREE.ShaderMaterial({
    name,
    defines,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader: QUAD_VERTEX,
    fragmentShader: QUAD_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog,
    blending: blend ? THREE.NormalBlending : THREE.AdditiveBlending,     // Modulate : Additive
  });
}

function quadMaterial(def) {
  const defines = {};
  if (def.tile) defines.PFX_TILE = '';
  if (def.clip > 0) defines.PFX_CLIP = '';
  return pfxMaterial(`pfx ${def.look}`, def.blend, def.fog, defines, {
    map: { value: def.texture },
    tileMap: { value: def.tile },
    clipThreshold: { value: def.clip },
  });
}

function trailMaterial(def) {
  return pfxMaterial(`pfx ${def.look}`, def.blend, false, {}, {
    map: { value: def.texture },
    tileMap: { value: null },
    clipThreshold: { value: 0 },
  });
}

// The models' materials as the game has them (VuMaterialAsset) where the glTF export lost it:
// the layer they draw in (the asset's translucency type: 13 added onto the picture, 12
// see-through, 1 opaque; the draw 0x140276a40 uses it as the layer),
// textures sliding by fmod(time, loop) / loop (AnimLoopTimeU/V, seconds), DiffuseAlpha, fog, how
// much of the sky cube map they reflect (EnvironmentAmount) and a rim light (RimLightingColor
// x (1 - |N.V|)^4, added to the lit colour).
const MATERIALS = {
  Powerup_Electron: { layer: 13, scroll: [0, 0.6] },
  Pfx_Fire_Flame: { layer: 13, scroll: [0, 1] },         // the backfires' flame (additive, V scrolls in 1 s)
  Powerup_Electron_Powerup_Tornado_Ring: { layer: 13, scroll: [0, 0.6], alpha: 0.5 },   // Powerup/Tornado_Ring
  Pfx_FogB: { layer: 13, scroll: [1, 2] },                                            // Powerup/Tornado_Cone
  Powerup_Toughness_FX: { layer: 13, scroll: [0, -0.5], fog: true },                   // Powerup/Toughness_B
  Glass: { layer: TRANSLUCENT, reflect: 1 },                                           // Powerup/Bubble
  Powerup_BasicShield: { layer: TRANSLUCENT, scroll: [0, 2], fog: true, reflect: 0.25, rim: [0.9216, 0.9804, 1] },
  Powerup_PoliceChase_Powerup_PoliceChase_Glass: { layer: TRANSLUCENT, alpha: 0.7 },
  CharacterAbility_DiscoBall: { reflect: 1 },
  Powerup_Firework: { fog: true },
  Powerup_Scattershot: { fog: true },
};

/** A loaded model (a glTF scene) as parts { geometry, look, matrix (the part in the model, scene
 * axes) }. A look is { material, layer, scroll, reflect, rim }: the material lit as the game lights
 * its models (like the scenery, level-look.js: Lambert, or unlit), in the game's colour (the export
 * made DiffuseColor linear), alpha and blending. */
export function modelParts(root) {
  root.updateMatrixWorld(true);
  const looks = new Map();
  const parts = [];
  root.traverse((node) => {
    if (!node.isMesh) return;
    if (!looks.has(node.material)) looks.set(node.material, modelLook(node.material));
    parts.push({ geometry: node.geometry, look: looks.get(node.material), matrix: [...node.matrixWorld.elements] });
  });
  return parts;
}

function modelLook(m) {
  const fix = MATERIALS[m.name] ?? {};
  const opacity = fix.alpha ?? m.opacity;
  const layer = fix.layer ?? (m.transparent || opacity < 1 ? TRANSLUCENT : 0);
  if (m.map) m.map.colorSpace = THREE.NoColorSpace;          // the game's colours, as they are
  const params = {
    name: m.name, map: m.map, color: m.color.clone().convertLinearToSRGB(), vertexColors: m.vertexColors,
    side: m.side, opacity, alphaTest: m.alphaTest, fog: fix.fog === true,
    transparent: layer > 0, depthWrite: layer === 0,
    blending: layer === 13 ? THREE.AdditiveBlending : THREE.NormalBlending,
  };
  const material = m.isMeshBasicMaterial ? new THREE.MeshBasicMaterial(params) : new THREE.MeshLambertMaterial(params);
  return { material, layer, scroll: fix.scroll ?? null, reflect: fix.reflect ?? 0, rim: fix.rim ?? null };
}

/** The models of a PfxWorld: per model, per part, instances with their own material and a
 * see-through copy. */
export class GeomBatches {
  /** environment: the sky cube map reflective models reflect (none: they don't). */
  constructor(group, library, environment) {
    this.group = group;
    this.library = library;
    this.environment = environment;
    this.batches = new Map();        // model name -> [{ local, solid, faded }]
    this.looks = new Map();          // library look -> this world's { solid, faded } materials
    this.slides = [];                // sliding textures, { texture, loop } (level-look.js)
    this.all = [];                   // every Instances
    this.local = new Array(16);
    this.world = new Array(16);
    this.scene = new Array(16);
  }

  begin() {
    for (const instances of this.all) instances.count = 0;
  }

  /** A geometry pattern's particles (0x1402e6f10): the model scaled by the particle's and the
   * effect's sizes, turned by its angles, placed at it, then by the effect (Object space). */
  draw(pattern, system, cam) {
    const def = pattern.def;
    const list = pattern.particles;
    if (!list.length) return;
    const batch = this.#batch(def.model);
    if (!batch) return;
    const D = def.space === OBJECT ? system.M : null;
    // faded by how far the draw transform's origin is (the game's: not the particle's)
    const d = D ? Math.hypot(D[12] - cam.ex, D[13] - cam.ey, D[14] - cam.ez) : Math.hypot(cam.ex, cam.ey, cam.ez);
    const [nearMin, nearMax] = def.nearFade;
    const [farMin, farMax] = def.farFade;
    const near = d <= nearMin ? 0 : d < nearMax ? (d - nearMin) / (nearMax - nearMin) : 1;
    const far = d <= farMin ? 0 : d < farMax ? (d - farMin) / (farMax - farMin) : 1;
    const fade = (1 - far) * near;
    if (!(fade > EPSILON)) return;
    const [sr, sg, sb, sa] = system.color;
    const L = this.local;
    for (const p of list) {
      const r = clamp01(sr * p.r * fade), g = clamp01(sg * p.g * fade), b = clamp01(sb * p.b * fade);
      const a = clamp01(sa * p.a * fade);
      const s = system.scale * p.scale;
      eulerMatrix(p.rx, p.ry, p.rz, L);
      for (let axis = 0; axis < 12; axis += 4) {
        L[axis] *= s; L[axis + 1] *= s; L[axis + 2] *= s;
      }
      L[12] = p.px; L[13] = p.py; L[14] = p.pz;
      const W = D ? multiply4(D, L, this.world) : L;
      toScene(W, this.scene);
      const faded = a < OPAQUE;
      for (const part of batch) (faded && part.faded ? part.faded : part.solid).add(this.scene, part.local, r, g, b, a);
    }
  }

  /** Instance counts to the GPU; sliding textures moved on to `time`. */
  finish(time) {
    for (const instances of this.all) instances.finish();
    slide(this.slides, time);
  }

  /** A model's instanced meshes made now (race/warm-up.js), if it has loaded. */
  prepare(name) {
    this.#batch(name);
  }

  #batch(name) {
    let batch = this.batches.get(name);
    if (batch) return batch;
    const parts = this.library.model(name);
    if (!parts) return null;
    batch = parts.map((part) => {
      const look = this.#look(part.look);
      const solid = new Instances(part.geometry, look.solid, part.look.layer);
      const faded = look.faded ? new Instances(part.geometry, look.faded, TRANSLUCENT) : null;
      for (const instances of [solid, faded]) {
        if (!instances) continue;
        this.all.push(instances);
        this.group.add(instances.mesh);
      }
      return { local: part.matrix, solid, faded };
    });
    this.batches.set(name, batch);
    return batch;
  }

  /** This world's copies of a model material: tinted per instance, its texture sliding, the sky
   * reflected; an opaque one also see-through, for when it fades. */
  #look(look) {
    let own = this.looks.get(look);
    if (own) return own;
    const map = look.scroll && look.material.map ? look.material.map.clone() : look.material.map;
    if (map !== look.material.map) this.slides.push({ texture: map, loop: look.scroll });
    const copy = () => {
      const m = instanceColoured(look.material.clone(), look.rim);
      m.map = map;
      if (look.reflect && this.environment) {
        m.envMap = this.environment;
        m.combine = THREE.MixOperation;              // lerp(lit colour, sky, EnvironmentAmount)
        m.reflectivity = look.reflect;
        m.envMapRotation.set(-Math.PI / 2, 0, 0);     // looked up in the game's axes, y flipped (vu-material.js)
      }
      return m;
    };
    const solid = copy();
    let faded = null;
    if (look.layer === 0) {
      faded = copy();
      faded.transparent = true;
      faded.depthWrite = false;
    }
    own = { solid, faded };
    this.looks.set(look, own);
    return own;
  }

  dispose() {
    for (const instances of this.all) instances.dispose();
    for (const { solid, faded } of this.looks.values()) {
      solid.dispose();
      faded?.dispose();
    }
    for (const { texture } of this.slides) texture.dispose();
    this.all.length = 0;
    this.batches.clear();
    this.looks.clear();
  }
}

/** One part of a model drawn at many places: an InstancedMesh growing as needed, with an RGBA
 * colour per instance (pfxColor). Its geometry shares the loaded model's vertices. */
class Instances {
  constructor(template, material, renderOrder) {
    this.geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(template.attributes)) this.geometry.setAttribute(name, attribute);
    this.geometry.setIndex(template.index);
    this.capacity = 0;
    this.count = 0;
    this.mesh = new THREE.InstancedMesh(this.geometry, material, 1);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;             // its instances move every frame
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.#allocate(16);
  }

  /** One more instance: at world x local (scene axes), coloured r, g, b, a. */
  add(world, local, r, g, b, a) {
    if (this.count === this.capacity) this.#allocate(this.capacity * 2);
    multiply4(world, local, this.mesh.instanceMatrix.array, this.count * 16);
    const c = this.colours.array;
    const o = this.count * 4;
    c[o] = r; c[o + 1] = g; c[o + 2] = b; c[o + 3] = a;
    this.count++;
  }

  finish() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    upload(this.mesh.instanceMatrix, this.count * 16);
    upload(this.colours, this.count * 4);
  }

  #allocate(capacity) {
    const matrices = new Float32Array(capacity * 16);
    const colours = new Float32Array(capacity * 4);
    if (this.colours) {
      matrices.set(this.mesh.instanceMatrix.array.subarray(0, this.count * 16));
      colours.set(this.colours.array.subarray(0, this.count * 4));
    }
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16).setUsage(THREE.DynamicDrawUsage);
    this.colours = new THREE.InstancedBufferAttribute(colours, 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('pfxColor', this.colours);
    this.capacity = capacity;
  }

  /** Its instance matrices and colours released; the model's vertices stay (the library's, shared). */
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    for (const name of Object.keys(this.geometry.attributes)) if (name !== 'pfxColor') this.geometry.deleteAttribute(name);
    this.geometry.setIndex(null);
    this.geometry.dispose();
  }
}

/** The material, multiplied by the instance's colour (pfxColor) where it takes its vertex
 * colours; with a rim light of colour `rim` (a Lambert material's). */
function instanceColoured(material, rim) {
  const rimColour = rim && { value: new THREE.Color(...rim) };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 pfxColor;\nvarying vec4 vPfxColor;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPfxColor = pfxColor;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vPfxColor;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor *= vPfxColor;');
    if (rimColour) {
      shader.uniforms.pfxRim = rimColour;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 pfxRim;')
        .replace('#include <envmap_fragment>', `float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
rim *= rim;
outgoingLight += rim * rim * pfxRim;
#include <envmap_fragment>`);
    }
  };
  material.customProgramCacheKey = () => (rim ? 'pfx rim' : 'pfx');
  return material;
}

/** A matrix in the game's axes as the scene's: A M A, A turning (x, y, z) into (-x, z, y). */
function toScene(m, out) {
  out[0] = m[0]; out[1] = -m[2]; out[2] = -m[1]; out[3] = 0;
  out[4] = -m[8]; out[5] = m[10]; out[6] = m[9]; out[7] = 0;
  out[8] = -m[4]; out[9] = m[6]; out[10] = m[5]; out[11] = 0;
  out[12] = -m[12]; out[13] = m[14]; out[14] = m[13]; out[15] = 1;
  return out;
}

/** out[offset..] = a b (a after b), 4x4 matrices stored like three.js's. */
function multiply4(a, b, out, offset = 0) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    for (let r = 0; r < 4; r++) out[offset + c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
  }
  return out;
}
