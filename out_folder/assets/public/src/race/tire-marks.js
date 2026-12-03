// The tyre tracks, laid and drawn as the game does it (VuTireTrackManager, the exe's 0x1402696c0 ..
// 0x14026bbd0): ribbons on the ground behind the wheels (wheel-effects.js lays them) and the Earth
// Strike's cracks (props.js track()).
// - A track (VuTireTrackParams 0x140269630: Width, ScaleV, Min Dist, Min Vel, an offset across and
//   up, FadeTime, and the draw's 75 / 100 m; a wheel's own from WheelDB, 0x140062e00) is updated
//   once a frame (0x14026a9e0) with: on the ground or not, sliding or not, the surface, the
//   contact point, the ground's normal, the point's velocity, the light under the car and the
//   tyre's width scale. It lays a ribbon only while on the ground, moving along it faster than
//   Min Vel, and its type (SurfaceTableDB TireTracks) has an entry for the surface: SlideOn while
//   the tyre slides, SlideOff otherwise (sand, dirt, grass, snow, mud always; rock, wood, glass,
//   ice only sliding).
// - The ribbon's newest point rides on the wheel (the point moved Offset across the ribbon's way
//   and Lift up the normal; Width wide, square to its way along the ground) until the wheel is
//   more than Min Dist from the point before; then a new one starts there. Leaving the ground,
//   slowing down, or a change of entry (the surface, sliding) ends the ribbon; a new one then
//   starts where the old one ended.
// - Every point fades from when it is laid: its alpha falls by 1 / FadeTime a second (the wheels'
//   0.25 s, the cracks' 2 s). Once a point is see-through the ones before it go; a ribbon down to
//   its last point goes (0x14026b410, the "Final" phase, after the cars).
// - Pools (0x14026a380): 64 ribbons and 1024 points for the race; with none left, nothing is laid.
// - Drawn (0x14026b708, the TireTrack shader: texture x vertex colour, blended one / one - src
//   alpha) as a strip per ribbon within 100 m of the camera: across it the texture's columns TexX0
//   to TexX1, along it repeating every (TexX1 - TexX0) / (ScaleV x Width) per metre; its colour
//   the entry's AmbientTint to DiffuseTint by the light, times the point's alpha and faded out from
//   75 to 100 m from the camera (premultiplied). Lift keeps it off the ground; no fog.
// The web keeps the points in typed arrays and draws each texture's ribbons with one mesh, its
// buffers made once and refilled each frame. The pools are the game's for its 6 cars, grown with
// the cars online (web). Positions are in the game's axes (X right, Y forward, Z up); the scene's
// are (-x, z, y).
import * as THREE from 'three';

const GAME_CARS = 6;               // the cars of the game's races, which its pools are for
const NONE = -1;
const RENDER_ORDER = -1.5;         // on the ground: before the other see-through things and the sea (-1)
const ZERO = [0, 0, 0];
const UP = [0, 0, 1];

export class TireMarks {
  /** data: physics.json tireTracks ({ params, pool, types }); library: the race's PfxLibrary (the
   * textures); scene: where the ribbons draw; cars: the cars in the race. */
  constructor(data, library, scene, cars) {
    this.params = data.params;
    const grow = Math.max(1, cars / GAME_CARS);
    const S = (this.maxStrips = Math.ceil(data.pool.strips * grow));
    const N = (this.maxNodes = Math.ceil(data.pool.nodes * grow));
    // the points (the manager's nodes): middle and edges (game axes), the light under the car,
    // alpha, the distance along the ribbon; linked in their ribbon, oldest first
    this.mid = new Float32Array(N * 3);
    this.edgeL = new Float32Array(N * 3);
    this.edgeR = new Float32Array(N * 3);
    this.light = new Float32Array(N);
    this.alpha = new Float32Array(N);
    this.along = new Float32Array(N);
    this.next = new Int32Array(N).fill(NONE);
    this.prev = new Int32Array(N).fill(NONE);
    this.freeNodes = new Int32Array(N);
    for (let i = 0; i < N; i++) this.freeNodes[i] = N - 1 - i;
    this.nodesFree = N;
    // the ribbons (its segments): first and last point, count, entry, width, ScaleV, fade rate,
    // draw distances, ended, bounds; linked in the list of ribbons out
    this.first = new Int32Array(S).fill(NONE);
    this.last = new Int32Array(S).fill(NONE);
    this.count = new Int32Array(S);
    this.entry = new Array(S).fill(null);
    this.width = new Float32Array(S);
    this.scaleV = new Float32Array(S);
    this.fade = new Float32Array(S);
    this.far = new Float32Array(S);
    this.near = new Float32Array(S);
    this.ended = new Uint8Array(S);
    this.box = new Float32Array(S * 6);
    this.sNext = new Int32Array(S).fill(NONE);
    this.sPrev = new Int32Array(S).fill(NONE);
    this.freeStrips = new Int32Array(S);
    for (let i = 0; i < S; i++) this.freeStrips[i] = S - 1 - i;
    this.stripsFree = S;
    this.head = NONE;
    this.tail = NONE;
    this.tracks = 0;
    // the types (Default: the wheels', EarthStrike), each a texture drawn by its own mesh
    this.types = {};
    this.groups = [];
    for (const [name, t] of Object.entries(data.types)) {
      const group = new Group(library.texture(t.texture, true), library.loads?.get(library.texture(t.texture, true)), N, scene, name);
      this.groups.push(group);
      const entries = (list) => new Map(Object.entries(list ?? {}).map(([surface, e]) => [surface, {
        u0: e.u[0], u1: e.u[1], group,
        ambient: e.ambient.map((c) => c / 255), diffuse: e.diffuse.map((c) => c / 255),
      }]));
      this.types[name] = { name, texture: t.texture, off: entries(t.slideOff), on: entries(t.slideOn) };
    }
  }

  /** Once the textures are there (a promise). */
  ready() {
    return Promise.all(this.groups.map((g) => g.loaded));
  }

  /** A new track: { type ('Default'), width, scaleV, minDist, minVel, offset, lift, fadeTime }
   * (the rest as physics.json's params). */
  track(options = {}) {
    const p = this.params;
    const pick = (key) => options[key] ?? p[key];
    this.tracks++;
    return {
      type: this.types[options.type ?? 'Default'] ?? this.types.Default,
      width: pick('width'), scaleV: pick('scaleV'), minDist: pick('minDist'), minVel: pick('minVel'),
      offset: pick('offset'), lift: pick('lift'), fadeTime: pick('fadeTime'),
      far: pick('drawDistance'), near: pick('fadeDistance'),
      entry: null,             // the entry of its ribbon being laid (the track's +0x70)
      strip: NONE,             // and that ribbon (+0x78)
    };
  }

  /** Whether the track is laying a ribbon now. */
  laying(track) {
    return track.strip !== NONE;
  }

  /** A ribbon laid by hand (props.track: the Earth Strike's cracks; SurfaceTableDB TireTracks
   * EarthStrike, surface <none>, not sliding, in full light, as 0x14006a230 updates it):
   * add(point, normal, velocity) once a frame, add(null) off the ground, end() when done.
   * options: { type, or texture (its file), width, scaleV, fadeTime }. */
  ribbon(options = {}) {
    const type = options.type ?? Object.keys(this.types).find((k) => options.texture?.endsWith(`${this.types[k].texture}.png`)) ?? 'EarthStrike';
    const track = this.track({ type, width: options.width, scaleV: options.scaleV, fadeTime: options.fadeTime });
    return {
      add: (point, normal, velocity) => this.update(track, !!point, false, '<none>', point ?? ZERO, normal ?? UP, velocity ?? ZERO, 1, 1),
      end: () => this.drop(track),
    };
  }

  /** The track's ribbon ends here (its wheel put somewhere else). */
  cut(track) {
    if (track.strip !== NONE) this.ended[track.strip] = 1;
    track.strip = NONE;
    track.entry = null;
  }

  /** No more of the track: its ribbon ends and fades. (The game's Earth Strike leaves its last
   * ribbon unended, two see-through points kept to the race's end; here it goes.) */
  drop(track) {
    this.cut(track);
    this.tracks--;
  }

  /** A frame of the track (0x14026a9e0): ground, sliding (booleans); surface (a SurfaceDB name);
   * p the contact point, n the ground's normal (unit), v the point's velocity (game axes); light
   * 0..1; widthScale the tyre's width (spiked tyres' WheelScaleX). */
  update(track, ground, sliding, surface, p, n, v, light, widthScale) {
    const width = widthScale * track.width;
    let entry = null;
    let sx = 0; let sy = 0; let sz = 0;           // across the ribbon
    let ox = 0; let oy = 0; let oz = 0;           // its middle from the point
    if (ground) {
      const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
      const tx = v[0] - n[0] * vn; const ty = v[1] - n[1] * vn; const tz = v[2] - n[2] * vn;
      if (Math.hypot(tx, ty, tz) > track.minVel) {
        const e = (sliding ? track.type.on : track.type.off).get(surface);
        if (e) {
          entry = e;
          sx = ty * n[2] - tz * n[1]; sy = tz * n[0] - tx * n[2]; sz = tx * n[1] - ty * n[0];
          const l = Math.hypot(sx, sy, sz);
          sx /= l; sy /= l; sz /= l;
          ox = sx * track.offset + n[0] * track.lift;
          oy = sy * track.offset + n[1] * track.lift;
          oz = sz * track.offset + n[2] * track.lift;
        }
      }
    }
    const strip = track.strip;
    const hw = width * 0.5;
    if (entry === track.entry) {
      if (!entry) return;
      // the same ribbon: its last point rides on the wheel until Min Dist from the one before
      const last = this.last[strip];
      const before = this.prev[last];
      const m = this.mid;
      const d = Math.hypot(p[0] - m[before * 3], p[1] - m[before * 3 + 1], p[2] - m[before * 3 + 2]);
      if (d <= track.minDist) {
        this.#set(last, p, ox, oy, oz, sx, sy, sz, hw, d + this.along[before], light, 1);
        return;
      }
      const node = this.#push(strip);
      if (node === NONE) {                        // no points left: the ribbon ends
        this.ended[strip] = 1;
        track.strip = NONE;
        track.entry = null;
      } else this.#set(node, p, ox, oy, oz, sx, sy, sz, hw, d + this.along[before], light, 1);
      return;
    }
    // another entry, or none: the ribbon ends; a new one starts (at the end of the old)
    let from = NONE;
    if (strip !== NONE) {
      this.ended[strip] = 1;
      from = this.last[strip];
    }
    track.strip = NONE;
    track.entry = null;
    if (!entry) return;
    const s = this.#newStrip();
    if (s === NONE) return;
    this.entry[s] = entry;
    this.width[s] = width;
    this.scaleV[s] = track.scaleV;
    this.fade[s] = 1 / track.fadeTime;
    this.far[s] = track.far;
    this.near[s] = track.near;
    this.ended[s] = 0;
    track.strip = s;
    track.entry = entry;
    const a = this.first[s];
    if (from === NONE) this.#set(a, p, ox, oy, oz, sx, sy, sz, hw, 0, light, 1);
    else {
      for (let k = 0; k < 3; k++) {
        this.mid[a * 3 + k] = this.mid[from * 3 + k];
        this.edgeL[a * 3 + k] = this.edgeL[from * 3 + k];
        this.edgeR[a * 3 + k] = this.edgeR[from * 3 + k];
      }
      this.light[a] = this.light[from];
      this.alpha[a] = this.alpha[from];
      this.along[a] = 0;
    }
    this.#set(this.last[s], p, ox, oy, oz, sx, sy, sz, hw, 0, light, 1);
  }

  #set(node, p, ox, oy, oz, sx, sy, sz, hw, along, light, alpha) {
    const i = node * 3;
    const mx = p[0] + ox; const my = p[1] + oy; const mz = p[2] + oz;
    this.mid[i] = mx; this.mid[i + 1] = my; this.mid[i + 2] = mz;
    this.edgeL[i] = mx - sx * hw; this.edgeL[i + 1] = my - sy * hw; this.edgeL[i + 2] = mz - sz * hw;
    this.edgeR[i] = mx + sx * hw; this.edgeR[i + 1] = my + sy * hw; this.edgeR[i + 2] = mz + sz * hw;
    this.along[node] = along;
    this.light[node] = light;
    this.alpha[node] = alpha;
  }

  /** A point from the pool on the end of ribbon s (0x14026b390), or NONE. */
  #push(s) {
    if (this.nodesFree === 0) return NONE;
    const node = this.freeNodes[--this.nodesFree];
    const last = this.last[s];
    this.next[node] = NONE;
    this.prev[node] = last;
    if (last === NONE) this.first[s] = node;
    else this.next[last] = node;
    this.last[s] = node;
    this.count[s]++;
    return node;
  }

  /** A ribbon from the pool with its first two points (0x14026b1f0), or NONE: it needs a ribbon
   * and two points free. */
  #newStrip() {
    if (this.stripsFree === 0 || this.nodesFree < 2) return NONE;
    const s = this.freeStrips[--this.stripsFree];
    this.first[s] = NONE;
    this.last[s] = NONE;
    this.count[s] = 0;
    this.sPrev[s] = this.tail;
    this.sNext[s] = NONE;
    if (this.tail === NONE) this.head = s;
    else this.sNext[this.tail] = s;
    this.tail = s;
    this.#push(s);
    this.#push(s);
    return s;
  }

  #freeNode(node) {
    this.next[node] = NONE;
    this.prev[node] = NONE;
    this.freeNodes[this.nodesFree++] = node;
  }

  /** Ribbon s and its points back to the pools (0x14026b2a0). */
  #release(s) {
    for (let node = this.first[s]; node !== NONE;) {
      const next = this.next[node];
      this.#freeNode(node);
      node = next;
    }
    this.first[s] = NONE;
    this.last[s] = NONE;
    this.count[s] = 0;
    this.entry[s] = null;
    const a = this.sPrev[s]; const b = this.sNext[s];
    if (a === NONE) this.head = b; else this.sNext[a] = b;
    if (b === NONE) this.tail = a; else this.sPrev[b] = a;
    this.sPrev[s] = NONE;
    this.sNext[s] = NONE;
    this.freeStrips[this.stripsFree++] = s;
  }

  /** Once a frame, after the tracks' updates (0x14026b410): the points fade; the ones before a
   * see-through point go, and a ribbon down to one point goes; each ribbon's bounds. */
  tick(dt) {
    for (let s = this.head; s !== NONE;) {
      const nextStrip = this.sNext[s];
      const hw = this.width[s] * 0.5;
      const rate = this.fade[s];
      const b = s * 6;
      let x0 = Infinity; let y0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
      for (let node = this.first[s]; node !== NONE;) {
        const next = this.next[node];
        const a = this.alpha[node] - dt * rate;
        this.alpha[node] = a;
        if (a <= 0) {
          this.alpha[node] = 0;
          if (next !== NONE || this.ended[s]) {
            // the points before it go
            for (let q = this.prev[node]; q !== NONE; q = this.prev[node]) {
              const before = this.prev[q];
              this.prev[node] = before;
              if (before === NONE) this.first[s] = node;
              else this.next[before] = node;
              this.count[s]--;
              this.#freeNode(q);
            }
          }
        }
        const i = node * 3;
        const mx = this.mid[i]; const my = this.mid[i + 1]; const mz = this.mid[i + 2];
        if (mx - hw < x0) x0 = mx - hw;
        if (my - hw < y0) y0 = my - hw;
        if (mz - hw < z0) z0 = mz - hw;
        if (mx + hw > x1) x1 = mx + hw;
        if (my + hw > y1) y1 = my + hw;
        if (mz + hw > z1) z1 = mz + hw;
        node = next;
      }
      this.box[b] = x0; this.box[b + 1] = y0; this.box[b + 2] = z0;
      this.box[b + 3] = x1; this.box[b + 4] = y1; this.box[b + 5] = z1;
      if (this.prev[this.last[s]] === NONE) this.#release(s);
      s = nextStrip;
    }
  }

  /** Builds the ribbons' meshes for `camera` (0x14026b708). */
  draw(camera) {
    const e = camera.matrixWorld.elements;
    const ex = -e[12]; const ey = e[14]; const ez = e[13];     // the eye, game axes
    for (const g of this.groups) g.begin();
    const { mid, edgeL, edgeR, alpha, light, along, next } = this;
    for (let s = this.head; s !== NONE; s = this.sNext[s]) {
      const b = s * 6;
      const box = this.box;
      const cx = (box[b] + box[b + 3]) * 0.5; const cy = (box[b + 1] + box[b + 4]) * 0.5; const cz = (box[b + 2] + box[b + 5]) * 0.5;
      const radius = Math.hypot(box[b + 3] - box[b], box[b + 4] - box[b + 1], box[b + 5] - box[b + 2]) * 0.5;
      const far = this.far[s];
      if (!(Math.hypot(cx - ex, cy - ey, cz - ez) - radius < far)) continue;   // (no bounds yet: not drawn)
      const en = this.entry[s];
      const g = en.group;
      const near = this.near[s];
      const range = far - near;
      const vScale = (en.u1 - en.u0) / (this.scaleV[s] * this.width[s]);
      const A = en.ambient; const D = en.diffuse;
      let previous = NONE;
      for (let node = this.first[s]; node !== NONE; node = next[node]) {
        const i = node * 3;
        const d = Math.hypot(mid[i] - ex, mid[i + 1] - ey, mid[i + 2] - ez);
        const f = d <= near ? 0 : d < far ? (d - near) / range : 1;
        const a = (1 - f) * alpha[node];
        const t = light[node];
        const r = byte(((1 - t) * A[0] + t * D[0]) * a);
        const gg = byte(((1 - t) * A[1] + t * D[1]) * a);
        const bb = byte(((1 - t) * A[2] + t * D[2]) * a);
        const aa = byte(a);
        const v = vScale * along[node];
        const vertex = g.vertex(edgeL[i], edgeL[i + 1], edgeL[i + 2], en.u0, v, r, gg, bb, aa);
        g.vertex(edgeR[i], edgeR[i + 1], edgeR[i + 2], en.u1, v, r, gg, bb, aa);
        if (previous !== NONE) g.quad(previous, vertex);
        previous = vertex;
      }
    }
    for (const g of this.groups) g.finish();
  }

  /** What is out: { tracks, ribbons, points } (and the pools' sizes). */
  stats() {
    return { tracks: this.tracks, ribbons: this.maxStrips - this.stripsFree, points: this.maxNodes - this.nodesFree,
      maxRibbons: this.maxStrips, maxPoints: this.maxNodes, drawn: this.groups.reduce((n, g) => n + g.drawn, 0) };
  }

  /** Everything gone and its GPU copies released (the textures are the pfx library's). */
  dispose() {
    for (const g of this.groups) g.dispose();
    this.groups = [];
    this.head = NONE;
    this.tail = NONE;
  }
}

const byte = (x) => (x > 0 ? (x < 1 ? (x * 255 + 0.5) | 0 : 255) : 0);

/** The first `count` values of an attribute to the GPU (its range object kept: no allocation). */
function upload({ attribute, range }, count) {
  range.count = count;
  attribute.clearUpdateRanges();
  attribute.updateRanges.push(range);
  attribute.needsUpdate = true;
}

/** One texture's ribbons: a mesh whose buffers (two vertices a point, six indices a segment) are
 * refilled every frame. */
class Group {
  constructor(texture, loaded, maxNodes, scene, name) {
    const V = maxNodes * 2;
    this.loaded = loaded ?? Promise.resolve();
    this.positions = new Float32Array(V * 3);
    this.uvs = new Float32Array(V * 2);
    this.colours = new Uint8Array(V * 4);
    this.index = V > 65535 ? new Uint32Array(maxNodes * 6) : new Uint16Array(maxNodes * 6);
    const geometry = (this.geometry = new THREE.BufferGeometry());
    this.position = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage);
    this.colour = new THREE.BufferAttribute(this.colours, 4, true).setUsage(THREE.DynamicDrawUsage);
    this.indices = new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('uv', this.uv);
    geometry.setAttribute('markColor', this.colour);
    geometry.setIndex(this.indices);
    // the ranges to upload, kept (three.js reads them once and lets them go)
    this.ranges = [this.position, this.uv, this.colour, this.indices].map((attribute) => ({ attribute, range: { start: 0, count: 0 } }));
    this.material = markMaterial(texture, name);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = `tyre tracks ${name}`;
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.vertices = 0;
    this.count = 0;
    this.drawn = 0;
  }

  begin() {
    this.vertices = 0;
    this.count = 0;
  }

  /** A vertex (game axes; texture coordinates; colour bytes), its number. */
  vertex(x, y, z, u, v, r, g, b, a) {
    const n = this.vertices++;
    const p = n * 3;
    this.positions[p] = -x; this.positions[p + 1] = z; this.positions[p + 2] = y;
    this.uvs[n * 2] = u; this.uvs[n * 2 + 1] = v;
    const c = n * 4;
    this.colours[c] = r; this.colours[c + 1] = g; this.colours[c + 2] = b; this.colours[c + 3] = a;
    return n;
  }

  /** The segment between two points' vertex pairs (each: left, then right). */
  quad(a, b) {
    const i = this.index;
    const n = this.count;
    i[n] = a; i[n + 1] = a + 1; i[n + 2] = b;
    i[n + 3] = a + 1; i[n + 4] = b + 1; i[n + 5] = b;
    this.count = n + 6;
  }

  finish() {
    this.drawn = this.count / 6;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    const r = this.ranges;
    upload(r[0], this.vertices * 3);
    upload(r[1], this.vertices * 2);
    upload(r[2], this.vertices * 4);
    upload(r[3], this.count);
    this.geometry.setDrawRange(0, this.count);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// The TireTrack shader (VuCompiledShaderAsset TireTrack): texture x vertex colour; the colour is
// premultiplied by its alpha, and so blended: one, one - source alpha. Neither fog nor depth writes.
const VERTEX = /* glsl */ `
attribute vec4 markColor;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vUv = uv;
  vColor = markColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  gl_FragColor = texture2D(map, vUv) * vColor;
}
`;

function markMaterial(texture, name) {
  return new THREE.ShaderMaterial({
    name: `tyre tracks ${name}`,
    uniforms: { map: { value: texture } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    // the game's Lift keeps the ribbon off the ground; this keeps it off where the ground bends
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
}
