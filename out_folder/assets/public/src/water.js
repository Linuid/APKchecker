// The sea, drawn the way the game draws it (its Water/Complex/FogReflect shader, disassembled):
//   colour = lerp(lerp(ambient, diffuse, light), reflection, fresnel), then foam, then fog
//   light, foam   the surface's water map (red, green): shade under piers and cliffs, shore foam
//   reflection    the scene mirrored in the water plane, shifted by the slope of the surface
//   fresnel       the game's ramp, looked up with the angle between the view and the surface
//   slope         ocean waves over rectangles of the map (which also lift the surface) plus small
//                 ripples, which stand in for the game's animated water normal texture
// The graphics settings pick the game's other water shaders: without Water Reflection the water
// reflects the level's sky cube map instead (its Water/*/Fog shaders: the view bounced off the
// surface), without Water Normal Map there are no ripples (its Water/Simple shaders), and without
// Hi-Res Water Mesh the moving surface has half as many vertices along each side.
// The numbers come from the game in its own space: X right, Y forward, Z up. A point (x, y, z)
// of that space is (-x, z, y) in three.js, and the shaders work in game space where they can.
import * as THREE from 'three';

/** Layer of the objects the game mirrors in its water (docks, huts, rocks, cliffs, boats, sky). */
export const REFLECTED = 1;

const WAVES_PER_AREA = 24;    // the strongest components of each area's wave spectrum
const RIPPLES = 12;
const GRID = 2;               // metres between vertices where waves move the surface (the game's finest water grid)
const FLAT_GRID = 32;         // segments per side of a surface no waves reach
const REFLECTION_SCALE = 0.5; // size of the reflection image relative to the screen

export class Water {
  /** info: title.json's water section. */
  static async load(info) {
    const loader = new THREE.TextureLoader();
    const load = async (url, wrap = THREE.ClampToEdgeWrapping) => {
      const texture = await loader.loadAsync(`assets/${url}`);
      texture.flipY = false;                       // row 0 is the map's -Y edge, as the game stores it
      texture.wrapS = texture.wrapT = wrap;
      return texture;
    };
    const [fresnel, foam, maps, cube] = await Promise.all([
      load(info.fresnel),
      load(info.foam, THREE.RepeatWrapping),
      Promise.all(info.surfaces.map((s) => (s.map ? load(s.map) : null))),
      // Direct3D's cube face order (+X, -X, +Y, -Y, +Z, -Z) is WebGL's too
      info.reflectionCube ? new THREE.CubeTextureLoader().loadAsync(info.reflectionCube.map((f) => `assets/${f}`)) : null,
    ]);
    return new Water(info, { fresnel, foam, maps, cube });
  }

  constructor(info, textures) {
    this.options = { reflection: true, normalMap: true, detail: 1 };
    this.reflection = new Reflection();
    this.group = new THREE.Group();
    this.group.name = 'Sea';

    const rand = random(1);
    // a surface with no waves still needs one (empty) area for the shader's arrays
    const areas = info.waves.length ? info.waves : [{ center: [0, 0], size: [0, 0], angle: 0, decay: [0, 0] }];
    const uniforms = {
      uTime: { value: 0 },
      uGravity: { value: info.waves[0]?.gravity ?? 9.8 },
      uReflection: { value: this.reflection.target.texture },
      uReflectionMatrix: { value: this.reflection.matrix },
      uFresnel: { value: textures.fresnel },
      uFoam: { value: textures.foam },
      uAmbient: { value: new THREE.Vector4(...info.ambient) },
      uDiffuse: { value: new THREE.Vector4(...info.diffuse) },
      uFoamAmbient: { value: new THREE.Color(...info.foamAmbient) },
      uFoamDiffuse: { value: new THREE.Color(...info.foamDiffuse) },
      uFoamSize: { value: info.foamTextureSize },
      uArea: { value: areas.map((a) => new THREE.Vector4(a.center[0], a.center[1], a.size[0] / 2, a.size[1] / 2)) },
      uAreaFrame: {
        value: areas.map((a) => {
          const angle = THREE.MathUtils.degToRad(a.angle);
          return new THREE.Vector4(Math.cos(angle), Math.sin(angle), a.decay[0], a.decay[1]);
        }),
      },
      uWave: { value: info.waves.length ? areas.flatMap((a) => oceanWaves(a, rand)) : Array.from({ length: WAVES_PER_AREA }, () => new THREE.Vector4()) },
      uRipple: { value: ripples(info.ripples, info.waves[0]?.direction ?? 0, rand) },
      // the level's swells (VuDirectionalWaveEntity), which the cars ride too (physics/fluids.js)
      uSwell: { value: swellList(info).map((w) => new THREE.Vector4(w.center[0], w.center[1], w.size[0] / 2, w.size[1] / 2)) },
      uSwellFrame: {
        value: swellList(info).map((w) => {
          const angle = THREE.MathUtils.degToRad(w.angle);
          return new THREE.Vector4(Math.cos(angle), Math.sin(angle), w.lateralDecay, w.longitudinalDecay);
        }),
      },
      uSwellShape: { value: swellList(info).map((w) => new THREE.Vector4(w.maxHeight, w.period, w.speed, 0)) },
      uCube: { value: textures.cube },
    };
    this.uniforms = uniforms;
    this.surfaces = [];

    info.surfaces.forEach((surface, i) => {
      const wavy = info.waves.some((a) => overlaps(surface, a));
      const defines = { AREAS: areas.length, WAVES: WAVES_PER_AREA, SWELLS: swellList(info).length, RIPPLES, PLANAR_REFLECTION: 1, NORMAL_MAP: 1 };
      if (!this.#mirrors(surface, true)) delete defines.PLANAR_REFLECTION;
      const material = new THREE.ShaderMaterial({
        name: 'Water',
        defines,
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms, uMap: { value: textures.maps[i] ?? blankMap() } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        fog: true,
      });
      const mesh = new THREE.Mesh(this.#grid(surface, wavy), material);
      this.surfaces.push({ surface, wavy, mesh });
      mesh.name = `Water_${i + 1}`;
      mesh.position.set(-surface.center[0], surface.center[2], surface.center[1]);
      mesh.rotation.y = THREE.MathUtils.degToRad(surface.angle);
      mesh.renderOrder = -1;                       // under everything else that is see-through
      this.group.add(mesh);
    });
    this.reflection.plane.constant = -(info.surfaces[0]?.center[2] ?? 0);
  }

  /** reflection: mirror the scene (else the sky cube map); normalMap: ripples; detail: 1, or
   * 0.5 for half as many vertices along each side of the moving surface. */
  setOptions({ reflection = this.options.reflection, normalMap = this.options.normalMap, detail = this.options.detail }) {
    reflection = Boolean(reflection) || !this.uniforms.uCube.value;   // no cube map: keep the mirror
    normalMap = Boolean(normalMap);
    const detailChanged = detail !== this.options.detail;
    this.options = { reflection, normalMap, detail };
    for (const { surface, wavy, mesh } of this.surfaces) {
      const defines = mesh.material.defines;
      const mirror = this.#mirrors(surface, reflection);
      if (Boolean(defines.PLANAR_REFLECTION) !== mirror || Boolean(defines.NORMAL_MAP) !== normalMap) {
        if (mirror) defines.PLANAR_REFLECTION = 1;
        else delete defines.PLANAR_REFLECTION;
        if (normalMap) defines.NORMAL_MAP = 1;
        else delete defines.NORMAL_MAP;
        mesh.material.needsUpdate = true;
      }
      if (detailChanged && wavy) {
        mesh.geometry.dispose();
        mesh.geometry = this.#grid(surface, wavy);
      }
    }
  }

  /** Whether a surface shows the mirrored scene: the mirror is the first surface's plane, so a
   * surface elsewhere (`mirror: false`, a pool up a hill) takes the sky cube map, if there is one. */
  #mirrors(surface, reflection) {
    return reflection && (surface.mirror !== false || !this.uniforms.uCube.value);
  }

  #grid(surface, wavy) {
    const [sx, sy] = surface.size;
    const step = GRID / this.options.detail;
    return wavy
      ? surfaceGrid(surface, Math.min(512, Math.round(sx / step)), Math.min(512, Math.round(sy / step)))
      : surfaceGrid(surface, FLAT_GRID, FLAT_GRID);
  }

  /** Animate to `time` seconds and redraw the reflection for this frame's camera. */
  update(renderer, scene, camera, time) {
    this.uniforms.uTime.value = time;
    if (this.options.reflection) this.reflection.update(renderer, scene, camera);
  }
}

/** The scene mirrored in the water plane, drawn into a texture every frame, as the game's
 * planar reflection. Only objects on the REFLECTED layer are drawn (lights need it too). */
class Reflection {
  constructor() {
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.camera = new THREE.PerspectiveCamera();
    this.camera.layers.set(REFLECTED);
    this.target = new THREE.WebGLRenderTarget(1, 1);
    this.matrix = new THREE.Matrix4();             // world -> reflection image coordinates (projective)
    this.size = new THREE.Vector2();
  }

  update(renderer, scene, camera) {
    renderer.getDrawingBufferSize(this.size).multiplyScalar(REFLECTION_SCALE).round();
    if (this.size.x !== this.target.width || this.size.y !== this.target.height) {
      this.target.setSize(Math.max(1, this.size.x), Math.max(1, this.size.y));
    }
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    if (this.plane.distanceToPoint(eye) <= 0) return;               // under the water

    // mirror the camera: its position, what it looks at and its up direction
    const rotation = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rotation).add(eye);
    this.camera.position.copy(mirror(this.plane, eye));
    this.camera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(this.plane.normal);
    this.camera.lookAt(mirror(this.plane, look));
    this.camera.near = camera.near;
    this.camera.far = camera.far;
    this.camera.updateMatrixWorld();
    this.camera.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(this.camera.projectionMatrix)
      .multiply(this.camera.matrixWorldInverse);

    // Tilt the near plane onto the water (oblique clipping, as three.js's Reflector does), so
    // nothing under the water shows. It changes depth only: the matrix above stays right.
    const plane = this.plane.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = this.camera.projectionMatrix.elements;
    const q = new THREE.Vector4(
      (Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();

    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(target);
  }
}

function mirror(plane, point) {
  return point.clone().addScaledVector(plane.normal, -2 * plane.distanceToPoint(point));
}

/** The strongest waves of the game's ocean spectrum (Phillips, with the area's wind speed,
 * direction, directional power and suppression length) over one area: the frequencies of a
 * 32 x 32 Fourier grid over the rectangle. How the game scales heights is not known yet (that
 * is in its code); height multiplier x (largest wave for the wind) / 2 gives the title's calm
 * setting 10 cm waves. */
function oceanWaves(area, rand) {
  const [lx, ly] = area.size;
  const largest = (area.windSpeed * area.windSpeed) / area.gravity;
  const wind = THREE.MathUtils.degToRad(area.direction - area.angle);       // in the area's frame
  const bins = [];
  let total = 0;
  for (let n = -16; n < 16; n++) {
    for (let m = -16; m < 16; m++) {
      const kx = (2 * Math.PI * n) / lx;
      const ky = (2 * Math.PI * m) / ly;
      const k = Math.hypot(kx, ky);
      const along = k && (kx * Math.cos(wind) + ky * Math.sin(wind)) / k;
      if (along <= 0) continue;                                              // waves run with the wind
      const power = (Math.exp(-1 / (k * largest) ** 2) / k ** 4) * along ** area.directionalPower
        * Math.exp(-((k * area.suppression) ** 2));
      bins.push({ kx, ky, power });
      total += power;
    }
  }
  const rms = (area.heightMultiplier * largest) / 2;
  return bins
    .sort((a, b) => b.power - a.power)
    .slice(0, WAVES_PER_AREA)
    .map(({ kx, ky, power }) => new THREE.Vector4(kx, ky, rms * Math.sqrt((2 * power) / total), rand() * Math.PI * 2));
}

/** Short waves, 0.6 to 6 m long, spread around the wind (cos^power) and as steep as the game's
 * height factor asks: they stand in for the water normal texture the game builds as it runs. */
function ripples({ heightFactor, directionalPower }, direction, rand) {
  const out = [];
  for (let i = 0; i < RIPPLES; i++) {
    const k = (2 * Math.PI) / (0.6 * 10 ** (i / (RIPPLES - 1)));
    let spread = 0;
    do {
      spread = (rand() * 2 - 1) * (Math.PI / 2);
    } while (rand() > Math.cos(spread) ** directionalPower);
    const angle = THREE.MathUtils.degToRad(direction) + spread;
    const steepness = (0.04 * heightFactor) / Math.sqrt(RIPPLES);           // slope of each ripple
    out.push(new THREE.Vector4(k * Math.cos(angle), k * Math.sin(angle), steepness / k, rand() * Math.PI * 2));
  }
  return out;
}

function overlaps(surface, area) {
  const reach = (s) => Math.hypot(...s.size) / 2;
  return Math.hypot(surface.center[0] - area.center[0], surface.center[1] - area.center[1]) < reach(surface) + reach(area);
}

/** A flat grid over a surface, around its centre, with one water-map texel per map grid point. */
function surfaceGrid(surface, nx, ny) {
  const [sx, sy] = surface.size;
  const [mw, mh] = surface.mapSize ?? [2, 2];
  const position = new Float32Array((nx + 1) * (ny + 1) * 3);
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  for (let j = 0, v = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++, v++) {
      const x = sx * (i / nx - 0.5);                                         // game space, from the centre
      const y = sy * (j / ny - 0.5);
      position.set([-x, 0, y], v * 3);
      uv.set([((i / nx) * (mw - 1) + 0.5) / mw, ((j / ny) * (mh - 1) + 0.5) / mh], v * 2);
    }
  }
  const index = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const c = a + nx + 1;
      index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** Lit, foam-free water for a surface without a water map. */
function blankMap() {
  const texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

/** Seeded random numbers (mulberry32), so the sea looks the same every time. */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The track's swells (water.directionalWaves), at least one (a flat one) for the shader's arrays. */
function swellList(info) {
  const list = info.directionalWaves ?? [];
  return list.length ? list : [{ center: [0, 0], size: [2, 2], angle: 0, lateralDecay: 0, longitudinalDecay: 0, maxHeight: 0, period: 1, speed: 0 }];
}

const VERTEX = /* glsl */ `
#include <fog_pars_vertex>
uniform float uTime;
uniform float uGravity;
uniform mat4 uReflectionMatrix;
uniform vec4 uArea[AREAS];          // centre xy, half size xy (game space)
uniform vec4 uAreaFrame[AREAS];     // cos and sin of the area's angle, edge decay ratios x, y
uniform vec4 uWave[AREAS * WAVES];  // wave vector xy (area frame, rad/m), height, phase
uniform vec4 uSwell[SWELLS];        // centre xy, half size xy (game space)
uniform vec4 uSwellFrame[SWELLS];   // cos and sin of the swell's angle, lateral and longitudinal decay
uniform vec4 uSwellShape[SWELLS];   // max height, period (m), speed (m/s)
varying vec2 vUv;
varying vec2 vGame;
varying vec2 vSlope;
varying vec3 vWorld;
varying vec4 vReflection;

// height of the ocean waves and its slope (d/dx, d/dy) at a point
vec3 oceanWaves(vec2 p) {
  vec3 sum = vec3(0.0);
  for (int a = 0; a < AREAS; a++) {
    vec2 d = p - uArea[a].xy;
    vec2 cs = uAreaFrame[a].xy;
    vec2 q = vec2(dot(d, cs), dot(d, vec2(-cs.y, cs.x)));
    vec2 edge = uArea[a].zw - abs(q);
    if (edge.x <= 0.0 || edge.y <= 0.0) continue;
    vec2 fade = smoothstep(vec2(0.0), max(uAreaFrame[a].zw * uArea[a].zw, vec2(0.001)), edge);
    vec3 s = vec3(0.0);
    for (int i = 0; i < WAVES; i++) {
      vec4 w = uWave[a * WAVES + i];
      float phase = dot(w.xy, q) - sqrt(uGravity * length(w.xy)) * uTime + w.w;
      s += w.z * vec3(cos(phase), -sin(phase) * w.xy);
    }
    sum += fade.x * fade.y * vec3(s.x, s.y * cs.x - s.z * cs.y, s.y * cs.y + s.z * cs.x);
  }
  return sum;
}

float swellFade(float u, float d) {
  return u > d ? (cos(3.14159265 * (u - d) / (1.0 - d)) + 1.0) * 0.5 : 1.0;
}

// height of the level's swells and its slope (VuDirectionalWaveEntity 0x1403076d0): a sine along
// the swell's Y, moving at its speed, fading towards its sides and ends past the decay ratios
vec3 swells(vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < SWELLS; i++) {
    vec4 s = uSwellShape[i];
    if (s.x == 0.0) continue;
    vec2 d = p - uSwell[i].xy;
    vec2 cs = uSwellFrame[i].xy;
    vec2 q = vec2(dot(d, cs), dot(d, vec2(-cs.y, cs.x)));
    vec2 l = abs(q / uSwell[i].zw);
    if (max(l.x, l.y) >= 1.0) continue;
    float phase = 6.2831853 * (q.y - uTime * s.z) / s.y;
    float k = s.x * swellFade(l.x, uSwellFrame[i].z) * swellFade(l.y, uSwellFrame[i].w);
    float slope = 6.2831853 / s.y * cos(phase) * k;
    sum += vec3(sin(phase) * k, -cs.y * slope, cs.x * slope);
  }
  return sum;
}

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vGame = vec2(-world.x, world.z);
  vec3 wave = oceanWaves(vGame) + swells(vGame);
  vReflection = uReflectionMatrix * world;   // looked up where the flat water would be, as the game does
  world.y += wave.x;
  vSlope = wave.yz;
  vWorld = world.xyz;
  vUv = uv;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime;
uniform float uGravity;
uniform sampler2D uMap;             // red: light, green: foam
uniform sampler2D uFresnel;
uniform sampler2D uFoam;
uniform sampler2D uReflection;
uniform samplerCube uCube;
uniform vec4 uAmbient;
uniform vec4 uDiffuse;
uniform vec3 uFoamAmbient;
uniform vec3 uFoamDiffuse;
uniform float uFoamSize;
uniform vec4 uRipple[RIPPLES];      // wave vector xy (rad/m), height, phase
varying vec2 vUv;
varying vec2 vGame;
varying vec2 vSlope;
varying vec3 vWorld;
varying vec4 vReflection;

// slope of the ripples; like a mipmapped texture, ripples smaller than a pixel fade away
vec2 ripples(vec2 p) {
  float pixel = length(fwidth(p));
  vec2 slope = vec2(0.0);
  for (int i = 0; i < RIPPLES; i++) {
    vec4 w = uRipple[i];
    float k = length(w.xy);
    float phase = dot(w.xy, p) - sqrt(uGravity * k) * uTime + w.w;
    slope -= w.z * sin(phase) * w.xy * clamp(2.0 - pixel * k / 3.14159, 0.0, 1.0);
  }
  return slope;
}

void main() {
  vec3 look = normalize(vWorld - cameraPosition);
  vec3 view = vec3(-look.x, look.z, look.y);                 // game space
#ifdef NORMAL_MAP
  vec2 slope = vSlope + ripples(vGame);
#else
  vec2 slope = vSlope;
#endif
  vec3 normal = vec3(slope, 1.0);                            // not normalised, as in the game
  float fresnel = texture2D(uFresnel, vec2(clamp(-dot(view, normal), 0.0, 1.0), 0.5)).r;
#ifdef PLANAR_REFLECTION
  // the game shifts the reflection by the slope: across the view, and only ever downwards
  // (x is mirrored: the reflection image is drawn by a mirrored camera)
  vec2 shift = vec2(-dot(vec2(view.y, -view.x), slope), min(dot(view.xy, slope), 0.0)) * 0.5;
  vec4 reflection = vec4(texture2D(uReflection, vReflection.xy / vReflection.w + shift).rgb, 1.0);
#else
  // the view bounced off the surface, looked up in the sky cube map with y flipped (as the game does)
  vec3 bounce = view - 2.0 * dot(view, normal) * normal;
  vec4 reflection = vec4(textureCube(uCube, vec3(bounce.x, -bounce.y, bounce.z)).rgb, 1.0);
#endif
  vec4 map = texture2D(uMap, vUv);
  vec4 color = mix(mix(uAmbient, uDiffuse, map.r), reflection, fresnel);
  vec4 foam = texture2D(uFoam, vGame / uFoamSize);
  color = mix(color, vec4(mix(uFoamAmbient, uFoamDiffuse, map.r) * foam.rgb, foam.a), foam.a * map.g);
  gl_FragColor = color;
  #include <fog_fragment>
}
`;
