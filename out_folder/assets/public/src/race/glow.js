// The level's glows as the game draws them (tracks/<id>.json `glow`, from tools/web_glow.py in the
// toolkit): the sun's lens flare, the sun's (or moon's) corona and the lamps' coronas, additive
// sprites drawn over the 3D picture. A ray from the eye decides whether each one shows: it stops
// on the level's triangles whose collision material has "Corona Collision" (and on primitives and
// the level's corona occluder boxes), not on water, glass, the invisible ceilings or the cars.
//
// VuLensFlareEntity (tick 0x14021ce30, draw 0x14021d200 / 0x14021d360; LensFlareDB):
//   D = far plane - 1; the sun S = eye + dir * D (dir: the entity's Z axis) and the view's centre
//   C = eye + forward * D on the screen (u right, v down, 0..1). Each element sits at
//   lerp(S, C, Distance) + Offset on the screen, a square Size x the view's height / cos(its angle
//   off the view's axis) across, turned by (0.5 - u) x Rotation Amount + Rotation Offset about the
//   view's axis, showing Tex Coords of the texture, coloured Color with alpha
//   round(A x angle fade x occlusion): the angle fade is 1 while dir is within Fade Start Angle of
//   the view's axis, down to 0 at Fade End Angle; the occlusion goes up by dt / Occlusion Fade Time
//   while the ray from the eye along dir (D long) is clear, down while it is blocked.
// VuDirectionalCoronaEntity (0x140222b40, 0x140222eb0, 0x140223070): along the entity's -Y at D, a
//   square Texture Size % of the view's height, Texture Color, shown while its ray is clear.
// VuCoronaEntity (0x1402a2cf0, 0x1402a2fc0): at its position, within Draw Distance; its alpha fades
//   with the angle between the eye and its cone (its Y axis; both ways with Enable Back Light):
//   full inside Cone Angle / 2, none past Cone Angle / 2 + Penumbra Angle; and with distance over the
//   last Fade Distance metres; a square of Texture Size metres (or % of the view's height when
//   Texture Size Screen Space), turned like the flare's; shown while the ray from the eye to Query
//   Radius short of it is clear. A VuRotateMotionEntity may turn it (the lighthouse's lamp, in step
//   with its beams: both turn from the race's start).
// All are drawn last (the game's UiAdditive layer: blend SRC_ALPHA, ONE), untouched by the depth
// buffer and the fog; the colour correction (color-grade.js) goes over them.
import * as THREE from 'three';
import { axisAngle } from './level-motion.js';
import { multiply } from './space.js';

const MAX_QUADS = 256;
const loader = new THREE.TextureLoader();

export class Glow {
  /** race: the Race (its world's collision mesh, its clock); info: the track json's `glow`. */
  constructor(race, info) {
    this.race = race;
    this.info = info;
    this.mesh = race.world?.mesh ?? null;
    this.far = info.farPlane ?? 500;
    this.group = new THREE.Group();
    this.group.name = 'Glow';
    this.batches = new Map();                 // texture url -> { mesh, count, arrays }
    this.flare = info.flare ? { ...info.flare, occlusion: 0 } : null;
    this.sun = info.sunCorona ?? null;
    this.coronas = (info.coronas ?? []).filter((c) => c.visible !== false).map((c) => ({ ...c, base: c.matrix, W: [...c.matrix] }));
    this.occluders = info.occluders ?? [];
    // a street lamp's corona goes out when race/breakables.js breaks the lamp (OnBreak -> Hide)
    for (const c of this.coronas) {
      const at = c.hideOnBreak;
      if (at) c.lamp = race.breakables?.items?.find((i) => Math.hypot(i.p[0] - at[0], i.p[1] - at[1], i.p[2] - at[2]) < 0.05) ?? null;
    }
    this.blocks = decodeMask(race.track.info.collision?.corona, this.mesh?.count ?? 0);
    this.stat = { rays: 0, sprites: 0 };
    for (const url of [this.flare?.texture, this.sun?.texture, ...this.coronas.map((c) => c.texture)]) {
      if (url && !this.batches.has(url)) this.batches.set(url, makeBatch(url, this.group));
    }
    race.track.scene.add(this.group);
  }

  /** Each frame before the picture is drawn: dt the race's (0 while paused), camera the view's. */
  update(dt, camera) {
    for (const b of this.batches.values()) b.count = 0;
    this.stat.rays = 0;
    const view = this.#view(camera);
    if (this.flare) this.#flare(dt, view);
    if (this.sun) this.#sunCorona(view);
    for (const c of this.coronas) this.#corona(c, view);
    this.stat.sprites = 0;
    for (const b of this.batches.values()) {
      b.mesh.geometry.setDrawRange(0, b.count * 6);
      b.mesh.visible = b.count > 0;
      for (const a of b.attributes) a.needsUpdate = b.count > 0;
      this.stat.sprites += b.count;
    }
  }

  stats() {
    return { ...this.stat, flare: this.flare ? +this.flare.occlusion.toFixed(2) : null, coronas: this.coronas.length };
  }

  dispose() {
    this.group.removeFromParent();
    for (const b of this.batches.values()) {
      b.mesh.geometry.dispose();
      b.mesh.material.uniforms.map.value?.dispose();
      b.mesh.material.dispose();
    }
    this.batches.clear();
  }

  /** The camera in the game's axes, and what projecting a point needs. */
  #view(camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const p = camera.projectionMatrix.elements;
    return {
      camera,
      eye: [-e[12], e[14], e[13]],
      forward: norm([e[8], -e[10], -e[9]]),            // the camera looks down its -Z: game axes (-x, z, y)
      p00: p[0], p11: p[5],
      aspect: p[5] / p[0],
    };
  }

  /** A game-axes point on the screen: { x, y } (NDC), u, v (0..1, v down), depth (along the view), or null behind. */
  #project(view, g) {
    TMP.set(-g[0], g[2], g[1]).applyMatrix4(view.camera.matrixWorldInverse);
    const depth = -TMP.z;
    if (depth <= 1e-3) return null;
    const x = (TMP.x * view.p00) / depth;
    const y = (TMP.y * view.p11) / depth;
    return { x, y, u: (x + 1) / 2, v: (1 - y) / 2, depth };
  }

  #flare(dt, view) {
    const f = this.flare;
    const dir = f.direction;
    const D = this.far - 1;
    // the occlusion fades in and out (0x14021ce30); the ray runs as long as the flare is drawn
    const blocked = this.#blocked(view.eye, dir, D);
    const step = f.occlusionFadeTime > 0 ? dt / f.occlusionFadeTime : 1;
    f.occlusion = Math.min(Math.max(f.occlusion + (blocked ? -step : step), 0), 1);
    const c = dot(dir, view.forward);
    const cosEnd = Math.cos(f.fadeEnd);
    const cosStart = Math.cos(f.fadeStart);
    if (!(c > cosEnd) || f.occlusion <= 0) return;
    const fade = (c >= cosStart ? 1 : (c - cosEnd) / (cosStart - cosEnd)) * f.occlusion;
    const sun = this.#project(view, add(view.eye, dir, D));
    if (!sun) return;
    const centre = { u: 0.5, v: 0.5 };
    const batch = this.batches.get(f.texture);
    for (const el of f.elements) {
      const t = el.distance;
      const u = sun.u * (1 - t) + centre.u * t + el.offset[0];
      const v = sun.v * (1 - t) + centre.v * t + el.offset[1];
      const x = 2 * u - 1;
      const y = 1 - 2 * v;
      // the element sits at D along the ray through its point: its size shrinks with that ray's angle
      const cos = 1 / Math.hypot(x / view.p00, y / view.p11, 1);
      const alpha = Math.round(el.color[3] * 255 * fade) / 255;
      if (alpha <= 0) continue;
      const angle = (0.5 - u) * el.rotationAmount + el.rotationOffset;
      quad(batch, x, y, (2 * el.size) / (view.aspect * cos), (2 * el.size) / cos, angle, el.uv, el.color, alpha);
    }
  }

  #sunCorona(view) {
    const s = this.sun;
    const D = this.far - 1;
    if (this.#blocked(view.eye, s.direction, D)) return;
    const at = this.#project(view, add(view.eye, s.direction, D));
    if (!at) return;
    const h = (s.size * 0.02 * D) / at.depth;           // Texture Size % of the view's height, at D
    const angle = (0.5 - at.u) * s.rotationAmount + s.rotationOffset;
    quad(this.batches.get(s.texture), at.x, at.y, h / view.aspect, h, angle, FULL_UV, s.color, s.color[3]);
  }

  #corona(c, view) {
    if (c.lamp?.broken) return;
    let W = c.base;
    const t = this.race.clock ?? 0;
    if (c.motion?.active) {                            // turned by a VuRotateMotionEntity (level-dynamics.js' RotateNode)
      W = multiply(c.base, axisAngle(c.motion.axis, wrap(c.motion.speed * t), TMP_R), c.W);
    }
    if (c.spin) W = multiply(W, axisAngle(c.spinAxis, wrap(c.spin * t), TMP_R), c.W);
    const pos = [W[12], W[13], W[14]];
    const d = [view.eye[0] - pos[0], view.eye[1] - pos[1], view.eye[2] - pos[2]];
    const dist = Math.hypot(d[0], d[1], d[2]);
    if (dist > c.drawDistance || dist < 1e-4) return;
    const half = c.cone * 0.5;
    const outer0 = half + c.penumbra;
    const inner = Math.max(Math.min(half, outer0, Math.PI), 0);
    const outer = Math.max(Math.min(Math.max(half, outer0), Math.PI), 0);
    let cos = (d[0] * W[4] + d[1] * W[5] + d[2] * W[6]) / dist;      // against its cone: its Y axis
    if (c.backLight) cos = Math.abs(cos);
    const angle = Math.acos(Math.min(Math.max(cos, -1), 1));
    if (angle >= outer) return;
    const fade = angle > inner ? (outer - angle) / (outer - inner) : 1;
    let alpha = Math.round(c.color[3] * 255 * fade);
    if (alpha === 0) return;
    // shown while the ray from the eye to Query Radius short of it is clear (0x1402a2cf0)
    if (this.#blocked(view.eye, [-d[0] / dist, -d[1] / dist, -d[2] / dist], dist - c.queryRadius)) return;
    const at = this.#project(view, pos);
    if (!at) return;
    const size = c.screenSpace ? ((2 * dist) / view.p11) * c.size * 0.01 : c.size;
    if (c.fadeDistance > 0 && dist > c.drawDistance - c.fadeDistance) {
      alpha = Math.round(((c.drawDistance - dist) * alpha) / c.fadeDistance);
      if (alpha <= 0) return;
    }
    const h = (size * view.p11) / at.depth;
    const turn = (0.5 - at.u) * c.rotationAmount + c.rotationOffset;
    quad(this.batches.get(c.texture), at.x, at.y, h / view.aspect, h, turn, FULL_UV, c.color, alpha / 255);
  }

  /** Whether the ray from o along the unit d meets, within len, a triangle that stops coronas' rays
   * or an occluder box. */
  #blocked(o, d, len) {
    if (len <= 0) return false;
    this.stat.rays++;
    for (const b of this.occluders) if (rayBox(o, d, len, b)) return true;
    const M = this.mesh;
    if (!M?.count) return false;
    const N = M.nodes;
    const ix = 1 / d[0]; const iy = 1 / d[1]; const iz = 1 / d[2];
    const stack = STACK;
    let top = 0;
    stack[top++] = 0;
    while (top) {
      const n = stack[--top] * 8;
      let t0 = (N[n] - o[0]) * ix; let t1 = (N[n + 3] - o[0]) * ix;
      let tmin = Math.min(t0, t1); let tmax = Math.max(t0, t1);
      t0 = (N[n + 1] - o[1]) * iy; t1 = (N[n + 4] - o[1]) * iy;
      tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
      t0 = (N[n + 2] - o[2]) * iz; t1 = (N[n + 5] - o[2]) * iz;
      tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
      if (tmax < Math.max(tmin, 0) || tmin > len) continue;
      if (N[n + 7] < 0) {
        const first = N[n + 6];
        const end = first - N[n + 7];
        for (let k = first; k < end; k++) {
          const tri = M.order[k];
          if (this.blocks && !(this.blocks[tri >> 3] & (1 << (tri & 7)))) continue;
          const t = triangle(M, tri, o, d);
          if (t >= 0 && t <= len) return true;
        }
      } else {
        if (top + 2 > stack.length) return false;
        stack[top++] = N[n + 6];
        stack[top++] = N[n + 7];
      }
    }
    return false;
  }
}

const TMP = new THREE.Vector3();
const TMP_R = new Array(16);
const STACK = new Int32Array(256);
const FULL_UV = [0, 0, 1, 1];

function makeBatch(url, group) {
  const map = loader.load(`assets/${url}`);
  map.colorSpace = THREE.NoColorSpace;                // the game's colours, as they are
  map.flipY = false;                                  // v 0 is the image's top row, as in the game
  const position = new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 4 * 3), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 4 * 2), 2);
  const color = new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 4 * 4), 4);
  const index = new Uint16Array(MAX_QUADS * 6);
  for (let q = 0; q < MAX_QUADS; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 2, q * 4 + 1, q * 4 + 3], q * 6);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', uv.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', color.setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.ShaderMaterial({
    name: `Glow ${url}`,
    uniforms: { map: { value: map } },
    vertexShader: /* glsl */ `
      attribute vec4 color;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        vUv = uv;
        vColor = color;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        gl_FragColor = texture2D(map, vUv) * vColor;      // Basic/3dXyzUv: texture x gColor
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,                    // SRC_ALPHA, ONE
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'GlowSprites';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1e6;                              // after everything else
  mesh.visible = false;
  group.add(mesh);
  return { mesh, count: 0, position: position.array, uv: uv.array, color: color.array, attributes: [position, uv, color] };
}

/** A sprite: centre (NDC), full width and height (NDC), turned by angle (clockwise on the screen,
 * as the game's rotation about the view's axis), uv [x, y, w, h] (v down), colour rgb and alpha. */
function quad(batch, x, y, w, h, angle, uv, rgb, alpha) {
  if (!batch || batch.count >= MAX_QUADS) return;
  const q = batch.count++;
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  // corners (lx, lz) of the game's quad: (-,-) (+,-) (-,+) (+,+); lz up
  for (let k = 0; k < 4; k++) {
    const lx = k & 1 ? 0.5 : -0.5;
    const lz = k & 2 ? 0.5 : -0.5;
    const right = lx * cs + lz * sn;
    const up = -lx * sn + lz * cs;
    const i = q * 4 + k;
    batch.position[i * 3] = x + right * w;
    batch.position[i * 3 + 1] = y + up * h;
    batch.position[i * 3 + 2] = 0;
    batch.uv[i * 2] = uv[0] + (lx + 0.5) * uv[2];
    batch.uv[i * 2 + 1] = uv[1] + (0.5 - lz) * uv[3];
    batch.color[i * 4] = rgb[0];
    batch.color[i * 4 + 1] = rgb[1];
    batch.color[i * 4 + 2] = rgb[2];
    batch.color[i * 4 + 3] = alpha;
  }
}

/** Möller-Trumbore, both faces: the distance along the ray, or -1. */
function triangle(M, tri, o, d) {
  const V = M.vertices;
  const I = M.indices;
  const a = I[tri * 3] * 3;
  const b = I[tri * 3 + 1] * 3;
  const c = I[tri * 3 + 2] * 3;
  const e1x = V[b] - V[a]; const e1y = V[b + 1] - V[a + 1]; const e1z = V[b + 2] - V[a + 2];
  const e2x = V[c] - V[a]; const e2y = V[c + 1] - V[a + 1]; const e2z = V[c + 2] - V[a + 2];
  const px = d[1] * e2z - d[2] * e2y; const py = d[2] * e2x - d[0] * e2z; const pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-9) return -1;
  const inv = 1 / det;
  const tx = o[0] - V[a]; const ty = o[1] - V[a + 1]; const tz = o[2] - V[a + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y; const qy = tz * e1x - tx * e1z; const qz = tx * e1y - ty * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

/** Whether the ray o + d t, 0 <= t <= len, meets a box { centre, axes (rows), half }. */
function rayBox(o, d, len, box) {
  const A = box.axes;
  let tmin = 0;
  let tmax = len;
  for (let k = 0; k < 3; k++) {
    const ax = A[k * 3]; const ay = A[k * 3 + 1]; const az = A[k * 3 + 2];
    const e = (box.centre[0] - o[0]) * ax + (box.centre[1] - o[1]) * ay + (box.centre[2] - o[2]) * az;
    const f = d[0] * ax + d[1] * ay + d[2] * az;
    const h = box.half[k];
    if (Math.abs(f) > 1e-9) {
      let t1 = (e + h) / f;
      let t2 = (e - h) / f;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    } else if (-e - h > 0 || -e + h < 0) {
      return false;
    }
  }
  return true;
}

/** The collision entry's `corona`: one bit per triangle (base64, little-endian bits), or null. */
function decodeMask(text, count) {
  if (!text) return null;
  const raw = atob(text);
  if (raw.length * 8 < count) return null;
  const bits = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bits[i] = raw.charCodeAt(i);
  return bits;
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function add(o, d, t) {
  return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
}

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function wrap(a) {
  const TAU = Math.PI * 2;
  return a - Math.floor(a / TAU) * TAU;
}
