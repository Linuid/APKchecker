// The game's particle effects (VuPfx; the addresses are its functions in the exe), for the
// power-ups and abilities: assets/pfx/effects.json holds the effects as the game stores them
// (Generic.bin and Override.bin, by 9_web_assets.py), each part with only the values that differ
// from its class's defaults (CLASSES below).
//
// An effect (VuPfxSystem) is a set of patterns; a pattern is a list of particles and the processes
// that work on them. Parts run in the order of their names (the game keeps them in maps sorted by
// name, 0x140290010, 0x1402e4a70). Every frame (0x140290210) the effect's clock runs on and each
// pattern older than its Start Delay moves its particles by their velocity, ages and spins them,
// runs its processes in turn and drops the particles past their life, or with a negative alpha
// or size. The processes:
//   emit (the fountains, 0x1401ea660)  Spawn Per Second particles, up to Max Spawn Count, while the
//                        effect runs and the camera is within Spawn Distance of it: a random life,
//                        colour (one draw for all four channels), size, point of the Min..Max
//                        Position box and velocity, in the effect's frame (Space World) plus the
//                        effect's own velocity; quads also get a spin, stretch, World Scale Z and
//                        tile offset, models three angles and turn rates. A directional fountain
//                        points the velocity away from the effect's centre, keeping the speed.
//   tick alpha, alpha in/out, scale, world scale Z, dampen velocity, linear acceleration, spring
//                        change each particle older than their Start Delay by a rate per second
//   soft kill fade       fades the particles out while the effect is stopping
//   orient dir geom      turns a model particle's Y axis along its motion
// The patterns: quads (squares facing the camera), orbit quads (a ring of quads going round),
// models, trails (a ribbon through the points the effect moved along, one dropped Max Particle
// Count times per Lifespan) and recursive patterns (each particle carries an effect of its own,
// tinted by the particle's colour and gone with it).
// Space World particles stay where they were spawned; Space Object ones ride with the effect. An
// effect with a Duration stops spawning after it and ends once its last particle is gone; one
// without runs until stopped: softly (nothing new, the rest lives out) or at once. The effect's
// scale sizes its quads and models (not where they are); its colour tints everything.
// The simulation keeps the game's axes (X right, Y forward, Z up); pfx-draw.js draws it in the
// scene's. Not done: Spawn At Water Surface and the burst fountains (no effect here has them),
// soft particles, the models' Rejection Scale Modifier (a culling of tiny ones).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPowerUps } from '../race/power-ups.js';
import { GeomBatches, QuadLayers, eulerMatrix, modelParts } from './pfx-draw.js';

const DEG = Math.PI / 180;             // the data's angles are in degrees
const FLT_MAX = 3.4028235e38;
const EPSILON = 1.1920929e-7;          // FLT_EPSILON, the game's "nothing"
const WHITE = { R: 255, G: 255, B: 255, A: 255 };
const ORIGIN = { X: 0, Y: 0, Z: 0 };

// Each class's properties with the defaults its constructor sets, named as in the data: angles in
// degrees, Tick Scale and Tick World Scale Z rates in percent per second, colours 0..255.
const PATTERN = { 'Max Particle Count': 0, Space: 'World', 'Start Delay': 0 };                  // 0x1402e47e0
const QUAD_LOOK = {                                                                              // 0x1402edc30
  'Texture Asset': '', 'Blend Mode': 'Additive', Sorting: 'Above Water', 'Clip Threshold': 0,
  'Near Fade Min': 2, 'Near Fade Max': 4, 'Tile Texture Asset': '', 'Tile Scroll Speed U': 0,
  'Tile Scroll Speed V': 0, 'Tile Scroll Loop Time': 1, 'Tile Scale': 1, 'Max Stretch': FLT_MAX,
  'Fog Enabled': false, 'Center Offset': { X: 0, Y: 0 }, 'Step Count U': 1, 'Step Count V': 1,
  'Step Rate': 0, 'Softness Enabled': true, 'Softness Amount': 1,
};
const PARTICLE_LOOK = {
  'Min Lifespan': 1, 'Max Lifespan': 1, 'Min Color': WHITE, 'Max Color': WHITE, 'Min Scale': 1, 'Max Scale': 1,
};
const QUAD_SPAWN = {                                                                             // 0x1401eb270
  'Min Rotation': 0, 'Max Rotation': 0, 'Min Angular Velocity': 0, 'Max Angular Velocity': 0,
  'Min World Scale Z': 1, 'Max World Scale Z': 1, 'Min Directional Stretch': 0, 'Max Directional Stretch': 0,
  'Min Tile Offset U': 0, 'Max Tile Offset U': 0, 'Min Tile Offset V': 0, 'Max Tile Offset V': 0,
};
const MODEL_SPAWN = {                                                                            // 0x1401ec000
  'Min Rotation': ORIGIN, 'Max Rotation': ORIGIN, 'Min Angular Velocity': ORIGIN, 'Max Angular Velocity': ORIGIN,
};
const FOUNTAIN = {                                                                               // 0x1401e9b90
  'Spawn Per Second': 10, 'Max Spawn Count': 0, ...PARTICLE_LOOK, 'Min Position': ORIGIN, 'Max Position': ORIGIN,
  'Min Linear Velocity': { X: 0, Y: 0, Z: 5 }, 'Max Linear Velocity': { X: 0, Y: 0, Z: 5 },
  'Spawn At Water Surface': false, 'Spawn Distance': 500,
};
const CLASSES = {
  VuPfxSystem: { Duration: 0 },
  VuPfxQuadPattern: { ...PATTERN, ...QUAD_LOOK },
  VuPfxOrbitQuadPattern: {                                                                       // 0x1402ef030
    ...PATTERN, ...QUAD_LOOK, ...PARTICLE_LOOK, ...QUAD_SPAWN,
    'Orbital Radius': 1, 'Orbital Center': ORIGIN, 'Orbital Rotation': ORIGIN, 'Orbital Velocity': 0,
  },
  VuPfxGeomPattern: {                                                                            // 0x1402e6500
    ...PATTERN, 'Model Asset': '', 'Rejection Scale Modifier': 1,
    'Near Fade Min': 0, 'Near Fade Max': 0, 'Far Fade Min': FLT_MAX, 'Far Fade Max': FLT_MAX,
  },
  VuPfxTrailPattern: {                                                                           // 0x1402f19c0
    ...PATTERN, 'Trail Type': '2D Trail', Lifespan: 1, 'Fade In Time': 0, 'Fade Out Start Time': 0,
    Color: WHITE, Width: 1, 'Linear Velocity': ORIGIN, 'Spawn Distance': 500, 'Texture Asset': '',
    'Tex Coord Rate': 1, 'Blend Mode': 'Additive', Sorting: 'Above Water', 'Softness Enabled': true, 'Softness Amount': 1,
  },
  VuPfxRecursivePattern: { ...PATTERN, 'Child Pfx': '' },                                         // 0x1402f10f0
  VuPfxEmitQuadFountain: { ...FOUNTAIN, ...QUAD_SPAWN },
  VuPfxEmitDirectionalQuadFountain: { ...FOUNTAIN, ...QUAD_SPAWN },
  VuPfxEmitGeomFountain: { ...FOUNTAIN, ...MODEL_SPAWN },
  VuPfxEmitRecursiveFountain: { ...FOUNTAIN, ...MODEL_SPAWN },
  // a car's water spray (0x1401b3450): its particles come from the car's hull in the water
  // (physics/fluids.js spray()), handed to the effect through setSource()
  VuPfxEmitCarChassis: {},
  VuPfxTickAlpha: { 'Start Delay': 0, Rate: -1 },
  VuPfxTickAlphaInOut: { 'Fade In Duration': 1, 'Fade In Rate': 1, 'Fade Out Start Time': 2, 'Fade Out Rate': -1 },
  VuPfxTickDampenVelocity: { Amount: 0, 'Start Delay': 0 },
  VuPfxTickLinearAcceleration: { 'Accel X': 0, 'Accel Y': 0, 'Accel Z': 0, 'Start Delay': 0 },
  VuPfxTickScale: { 'Start Delay': 0, Rate: 0 },
  VuPfxTickWorldScaleZ: { 'Start Delay': 0, Rate: 0 },
  VuPfxSoftKillFade: { Rate: -1 },
  VuPfxSpringConstraint: { 'Spring Coeff': 1, 'Damping Coeff': 1, 'Start Delay': 0, 'Target X': 0, 'Target Y': 0, 'Target Z': 0 },
  VuPfxOrientDirGeom: {},
};
const PATTERNS = {
  VuPfxQuadPattern: 'quad', VuPfxOrbitQuadPattern: 'orbit', VuPfxGeomPattern: 'geom',
  VuPfxTrailPattern: 'trail', VuPfxRecursivePattern: 'recursive',
};
const SPACE = { World: 0, Object: 1 };
const WORLD = 0;
const BLEND = { Additive: 0, Modulate: 1 };
const SORTING = { 'Above Water': 0, 'Below Water': 1, UI: 2 };
const LAYERS = [13, 12, 8, 7, 19, 18];       // the render layer of Blend Mode + 2 x Sorting
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** An effect's tree compiled for the engine: defaults filled in, angles in radians, rates as
 * fractions, colours 0..1, patterns and processes in name order. */
function compileSystem(library, tree) {
  const p = properties('VuPfxSystem', tree.Properties);
  return { duration: p.Duration, patterns: children(tree).map(([name, node]) => compilePattern(library, name, node)).filter(Boolean) };
}

function children(node) {
  return Object.keys(node.ChildNodes ?? {}).sort().map((name) => [name, node.ChildNodes[name]]);
}

/** A part's properties: its class's defaults, overridden by what the data stores (a vector or
 * colour keeps the defaults of the components it leaves out). */
function properties(type, stored) {
  const out = {};
  for (const [key, value] of Object.entries(CLASSES[type])) {
    const own = stored?.[key];
    out[key] = own === undefined ? value : typeof value === 'object' ? { ...value, ...own } : own;
  }
  return out;
}

const vec3 = (v) => [v.X, v.Y, v.Z];
const radians = (v) => [v.X * DEG, v.Y * DEG, v.Z * DEG];
const rgba = (c) => [c.R / 255, c.G / 255, c.B / 255, c.A / 255];
const range = (p, name, f = (x) => x) => [f(p[`Min ${name}`]), f(p[`Max ${name}`])];

function compilePattern(library, name, node) {
  const kind = PATTERNS[node.Type];
  if (!kind) return null;
  const p = properties(node.Type, node.Properties);
  const def = {
    kind,
    name,
    maxCount: p['Max Particle Count'],
    space: SPACE[p.Space],
    startDelay: p['Start Delay'],
    processes: children(node).map(([, process]) => compileProcess(process)).filter(Boolean),
  };
  switch (kind) {
    case 'quad':
      return Object.assign(def, quadLook(library, p));
    case 'orbit': {
      const axes = eulerMatrix(...radians(p['Orbital Rotation']), new Array(16));
      return Object.assign(def, quadLook(library, p), particleLook(p), quadSpawn(p), {
        radius: p['Orbital Radius'],
        orbitCentre: vec3(p['Orbital Center']),
        orbitX: axes.slice(0, 3),
        orbitY: axes.slice(4, 7),
        orbitZ: axes.slice(8, 11),
        orbitSpeed: p['Orbital Velocity'] * DEG,
      });
    }
    case 'geom':
      library.model(p['Model Asset']);                     // starts loading it
      return Object.assign(def, {
        model: p['Model Asset'],
        nearFade: [p['Near Fade Min'], p['Near Fade Max']],
        farFade: [p['Far Fade Min'], p['Far Fade Max']],
      });
    case 'trail': {
      const texture = p['Texture Asset'];
      const blend = BLEND[p['Blend Mode']];
      return Object.assign(def, {
        ribbon: p['Trail Type'] === '3D Ribbon',
        life: p.Lifespan,
        fadeIn: p['Fade In Time'],
        fadeOutStart: p['Fade Out Start Time'],
        colour: rgba(p.Color),
        width: p.Width,
        velocity: vec3(p['Linear Velocity']),
        distance: p['Spawn Distance'],
        texture: texture ? library.texture(texture, true) : library.white,    // none: a plain ribbon
        texRate: p['Tex Coord Rate'],
        blend,
        layer: LAYERS[blend + 2 * SORTING[p.Sorting]],
        look: `trail|${texture}|${blend}`,
      });
    }
    case 'recursive':
      return Object.assign(def, { child: library.system(p['Child Pfx']) });
  }
  return null;
}

/** How a quad pattern draws (0x1402eaa40). */
function quadLook(library, p) {
  const texture = p['Texture Asset'];
  const tile = p['Tile Texture Asset'];
  const blend = BLEND[p['Blend Mode']];
  return {
    texture: texture ? library.texture(texture, false) : null,        // none draws nothing
    tile: tile ? library.texture(tile, true) : null,
    blend,
    layer: LAYERS[blend + 2 * SORTING[p.Sorting]],
    clip: p['Clip Threshold'],
    fog: p['Fog Enabled'],
    nearMin: p['Near Fade Min'],
    nearScale: 1 / (p['Near Fade Max'] - p['Near Fade Min']),      // Min = Max: a hard cut
    maxStretch: p['Max Stretch'],
    centre: [p['Center Offset'].X, p['Center Offset'].Y],
    steps: [p['Step Count U'], p['Step Count V']],
    stepRate: p['Step Rate'],
    tileSpeed: [p['Tile Scroll Speed U'], p['Tile Scroll Speed V']],
    tileLoop: p['Tile Scroll Loop Time'],
    tileScale: p['Tile Scale'],
    look: [texture, tile, blend, p['Clip Threshold'], p['Fog Enabled']].join('|'),
  };
}

function particleLook(p) {
  return { life: range(p, 'Lifespan'), colour: range(p, 'Color', rgba), scale: range(p, 'Scale') };
}

function quadSpawn(p) {
  return {
    rotation: range(p, 'Rotation', (a) => a * DEG),
    spin: range(p, 'Angular Velocity', (a) => a * DEG),
    worldScaleZ: range(p, 'World Scale Z'),
    stretch: range(p, 'Directional Stretch'),
    tileU: range(p, 'Tile Offset U'),
    tileV: range(p, 'Tile Offset V'),
  };
}

function compileProcess(node) {
  const type = node.Type;
  if (!CLASSES[type]) return null;
  const p = properties(type, node.Properties);
  switch (type) {
    case 'VuPfxEmitQuadFountain':
    case 'VuPfxEmitDirectionalQuadFountain':
      return {
        ...fountain(p),
        spawn: type === 'VuPfxEmitDirectionalQuadFountain' ? 'directional' : 'quad',
        ...quadSpawn(p),
      };
    case 'VuPfxEmitGeomFountain':
    case 'VuPfxEmitRecursiveFountain':
      return { ...fountain(p), spawn: 'model', angles: range(p, 'Rotation', radians), turn: range(p, 'Angular Velocity', radians) };
    case 'VuPfxTickAlpha':
      return { kind: 'alpha', delay: p['Start Delay'], rate: p.Rate };
    case 'VuPfxTickAlphaInOut':
      return {
        kind: 'alphaInOut', inTime: p['Fade In Duration'], inRate: p['Fade In Rate'],
        outStart: p['Fade Out Start Time'], outRate: p['Fade Out Rate'],
      };
    case 'VuPfxTickDampenVelocity':
      return { kind: 'dampen', delay: p['Start Delay'], amount: p.Amount };
    case 'VuPfxTickLinearAcceleration':
      return { kind: 'accelerate', delay: p['Start Delay'], accel: [p['Accel X'], p['Accel Y'], p['Accel Z']] };
    case 'VuPfxTickScale':
      return { kind: 'scale', delay: p['Start Delay'], rate: p.Rate / 100 };
    case 'VuPfxTickWorldScaleZ':
      return { kind: 'worldScaleZ', delay: p['Start Delay'], rate: p.Rate / 100 };
    case 'VuPfxSoftKillFade':
      return { kind: 'softKill', rate: p.Rate };
    case 'VuPfxSpringConstraint':
      return {
        kind: 'spring', delay: p['Start Delay'], spring: p['Spring Coeff'], damping: p['Damping Coeff'],
        target: [p['Target X'], p['Target Y'], p['Target Z']],
      };
    case 'VuPfxOrientDirGeom':
      return { kind: 'orient' };
    case 'VuPfxEmitCarChassis':
      return { kind: 'source', props: node.Properties ?? {} };
  }
  return null;
}

function fountain(p) {
  return {
    kind: 'emit',
    rate: p['Spawn Per Second'],
    maxSpawn: p['Max Spawn Count'],
    maxCount: Math.sign(p['Max Spawn Count']) * Math.round(Math.abs(p['Max Spawn Count'])),   // rounded half away from 0
    distance: p['Spawn Distance'],
    ...particleLook(p),
    position: range(p, 'Position', vec3),
    velocity: range(p, 'Linear Velocity', vec3),
  };
}

let loaded = null;

/** The effects and what they draw, once for the page: a PfxLibrary (a promise). */
export function loadPfx() {
  loaded ??= Promise.all([json('assets/pfx/effects.json'), loadPowerUps()])
    .then(([effects, powerUps]) => new PfxLibrary(effects, powerUps.models ?? {}))
    .catch((error) => {
      loaded = null;
      throw error;
    });
  return loaded;
}

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

/** The effects (compiled when first used), their textures and models (loaded when first used,
 * then kept for the page). */
class PfxLibrary {
  constructor(data, models) {
    this.trees = data.effects;
    this.textureFiles = data.textures;
    this.modelFiles = models;
    this.systems = new Map();        // name -> compiled effect, or null
    this.textures = new Map();       // `${name}|${repeat}` -> THREE.Texture
    this.loads = new Map();          // THREE.Texture -> promise, settled once it is usable (or can't be)
    this.images = new Map();         // name -> promise of its image
    this.models = new Map();         // name -> { parts, promise }
    this.loader = new GLTFLoader();
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);   // an untextured trail's
    this.white.needsUpdate = true;
    this.white.userData.ready = true;
  }

  /** An effect by name ('Powerup/Mystery'; a leading '/' is ignored, as the game's lookup does,
   * 0x1401e85f0), or null if there is none. */
  system(path) {
    const name = path.replace(/^\//, '');
    if (!this.systems.has(name)) {
      this.systems.set(name, null);                 // an effect inside itself stays empty
      const tree = this.trees[name];
      if (tree) this.systems.set(name, compileSystem(this, tree));
    }
    return this.systems.get(name);
  }

  /** A texture of the effects, its rows top first (the game's texture coordinates run down),
   * wrapping (tiles, trails) or clamped; usable once userData.ready. */
  texture(name, repeat) {
    const key = `${name}|${repeat}`;
    let texture = this.textures.get(key);
    if (!texture) {
      texture = new THREE.Texture();
      texture.flipY = false;
      texture.colorSpace = THREE.NoColorSpace;           // the game's colours, as they are
      texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.userData.ready = false;
      this.loads.set(texture, this.#image(name).then((image) => {
        texture.image = image;
        texture.needsUpdate = true;
        texture.userData.ready = true;
      }, (error) => console.warn(`pfx: texture ${name}:`, error)));
      this.textures.set(key, texture);
    }
    return texture;
  }

  #image(name) {
    if (!this.images.has(name)) {
      const file = this.textureFiles[name];
      this.images.set(name, file ? new THREE.ImageLoader().loadAsync(`assets/${file}`) : Promise.reject(new Error('not exported')));
    }
    return this.images.get(name);
  }

  /** A model's parts (pfx-draw.js modelParts), or null while it loads (or if it can't). */
  model(name) {
    let entry = this.models.get(name);
    if (!entry) {
      entry = { parts: null, promise: null };
      const file = this.modelFiles[name];
      entry.promise = file
        ? this.loader.loadAsync(`assets/${file}`).then((gltf) => {
          entry.parts = modelParts(gltf.scene);
        }, (error) => console.warn(`pfx: model ${name}:`, error))
        : Promise.resolve();
      this.models.set(name, entry);
    }
    return entry.parts;
  }

  /** Loads the textures and models of these effects (and of the effects inside them) now, so
   * they show from their first frame; a promise. */
  preload(names) {
    const waits = [];
    const seen = new Set();
    const visit = (def) => {
      if (!def || seen.has(def)) return;
      seen.add(def);
      for (const pattern of def.patterns) {
        for (const texture of [pattern.texture, pattern.tile]) if (this.loads.has(texture)) waits.push(this.loads.get(texture));
        if (pattern.kind === 'geom') {
          this.model(pattern.model);
          waits.push(this.models.get(pattern.model).promise);
        }
        visit(pattern.child);
      }
    };
    for (const name of names) visit(this.system(name));
    return Promise.all(waits);
  }
}

/** A particle. Every pattern's are alike: the fields of the class that made it are used. */
class Particle {
  constructor() {
    this.init();
  }

  /** As a pattern makes one (slot 9): white, size 1, new, everything else nothing. */
  init() {
    this.px = 0; this.py = 0; this.pz = 0;       // position
    this.vx = 0; this.vy = 0; this.vz = 0;       // velocity
    this.r = 1; this.g = 1; this.b = 1; this.a = 1;
    this.scale = 1;
    this.age = 0;
    this.life = 0;
    this.rot = 0; this.spin = 0;                 // a quad's roll and its rate (radians)
    this.wsz = 1;                                // World Scale Z
    this.stretch = 0;                            // Directional Stretch
    this.tu = 0; this.tv = 0;                    // tile offset
    this.orbit = 0;                              // an orbit quad's angle round the ring
    this.rx = 0; this.ry = 0; this.rz = 0;       // a model's Euler angles
    this.wx = 0; this.wy = 0; this.wz = 0;       // and their rates
    this.sideX = 0; this.sideY = 0; this.sideZ = 0;   // a trail point's side (the emitter's X axis)
    this.texU = 0;                               // and its texture coordinate along the trail
    this.child = null;                           // a recursive particle's effect
    return this;
  }
}

/** A running effect (VuPfxSystemInstance, 0x14028ff50). */
class System {
  constructor(def) {
    this.def = def;
    this.M = [...IDENTITY];          // where it is: 4x4, game axes, stored like three.js's
    this.velocity = [0, 0, 0];       // added to every particle it spawns
    this.state = 0;                  // 0 stopped (finished), 1 running, 2 stopping
    this.time = 0;
    this.scale = 1;
    this.color = [1, 1, 1, 1];
    this.follow = null;              // () => matrix, read every frame
    this.patterns = def.patterns.map((d) => new Pattern(d));
  }

  /** Running from the start (0x140226e00); the particles already there stay. */
  start() {
    this.state = 1;
    this.time = 0;
    for (const pattern of this.patterns) pattern.reset();
  }
}

class Pattern {
  constructor(def) {
    this.def = def;
    this.particles = [];             // oldest first
    this.emitters = def.processes.map((p) => (p.kind === 'emit' ? { spawned: 0, accum: 0 } : null));
    this.accum = 0;                  // a trail's: points due
    this.trailAge = 0;
    this.head = null;                // its point at the emitter
  }

  reset() {
    for (const e of this.emitters) {
      if (e) {
        e.spawned = 0;
        e.accum = 0;
      }
    }
    this.accum = 0;
    this.head = null;
  }
}

/** A hard stop: nothing left, at once (0x140226e90). */
function kill(world, system) {
  system.state = 0;
  for (const pattern of system.patterns) {
    for (const p of pattern.particles) release(world, p);
    pattern.particles.length = 0;
    pattern.head = null;
  }
}

function release(world, p) {
  if (p.child) {
    kill(world, p.child);
    p.child = null;
  }
  world.pool.push(p);
}

/** One frame of an effect (0x140290210). */
function tickSystem(world, system, dt) {
  if (system.state === 0) return;
  system.time += dt;
  let count = 0;
  for (const pattern of system.patterns) {
    if (pattern.def.startDelay < system.time) tickPattern(world, pattern, system, dt);
    count += pattern.particles.length;
  }
  if (system.state === 2 && count === 0) system.state = 0;
  if (system.def.duration > 0 && system.state === 1 && system.def.duration <= system.time) system.state = 2;
}

function tickPattern(world, pattern, system, dt) {
  const list = pattern.particles;
  switch (pattern.def.kind) {
    case 'quad':                                   // 0x1402eeaf0
      for (const p of list) {
        p.px += p.vx * dt; p.py += p.vy * dt; p.pz += p.vz * dt;
        p.age += dt;
        p.rot += p.spin * dt;
      }
      processes(world, pattern, system, dt);
      sweep(world, list, quadGone);
      break;
    case 'orbit':
      tickOrbit(world, pattern, system, dt);
      break;
    case 'geom':                                   // 0x1402e6a80
      for (const p of list) {
        p.px += p.vx * dt; p.py += p.vy * dt; p.pz += p.vz * dt;
        p.age += dt;
        p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      }
      processes(world, pattern, system, dt);
      sweep(world, list, modelGone);
      break;
    case 'trail':
      tickTrail(world, pattern, system, dt);
      break;
    case 'recursive':                              // 0x1402f13d0
      for (const p of list) {
        p.px += p.vx * dt; p.py += p.vy * dt; p.pz += p.vz * dt;
        p.age += dt;
        p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
        const child = p.child;
        if (child) {                               // placed, turned and tinted by its particle
          child.state = system.state;
          eulerMatrix(p.rx, p.ry, p.rz, child.M);
          child.M[12] = p.px; child.M[13] = p.py; child.M[14] = p.pz;
          child.color[0] = p.r; child.color[1] = p.g; child.color[2] = p.b; child.color[3] = p.a;
          tickSystem(world, child, dt);
        }
      }
      processes(world, pattern, system, dt);
      sweep(world, list, lifeOver);
      break;
  }
}

// when a particle goes: a quad (0x1402eeaf0), a model (0x1402e6a80), a recursive one (0x1402f13d0)
const quadGone = (p) => p.life - p.age < 0 || p.a < 0 || p.scale < 0 || p.wsz < 0;
const modelGone = (p) => p.age > p.life || p.a < 0 || p.scale < 0;
const lifeOver = (p) => p.age > p.life;

/** Drops the particles `dead` says, keeping the others' order. */
function sweep(world, list, dead) {
  let n = 0;
  for (const p of list) {
    if (dead(p)) release(world, p);
    else list[n++] = p;
  }
  list.length = n;
}

/** An orbit quad pattern (0x1402f00d0): a ring of Max Particle Count quads (spawned again
 * whenever all are gone), going round Orbital Center at Orbital Velocity. */
function tickOrbit(world, pattern, system, dt) {
  const def = pattern.def;
  const list = pattern.particles;
  if (list.length === 0 && def.maxCount !== 0) spawnRing(world, pattern, system);
  const X = def.orbitX, Y = def.orbitY, Z = def.orbitZ;
  const [ox, oy, oz] = def.orbitCentre;
  for (const p of list) {
    p.age += dt;
    p.rot += p.spin * dt;
    p.orbit += def.orbitSpeed * dt;
    const c = def.radius * Math.cos(p.orbit);
    const s = def.radius * Math.sin(p.orbit);
    const dx = X[0] * c + Y[0] * s, dy = X[1] * c + Y[1] * s, dz = X[2] * c + Y[2] * s;
    p.px = dx + ox; p.py = dy + oy; p.pz = dz + oz;
    p.vx = Z[1] * dz - Z[2] * dy; p.vy = Z[2] * dx - Z[0] * dz; p.vz = Z[0] * dy - Z[1] * dx;   // along the ring
  }
  processes(world, pattern, system, dt);
  sweep(world, list, quadGone);
}

function spawnRing(world, pattern, system) {                // 0x1402f0730
  const def = pattern.def;
  const S = def.space === WORLD ? system.M : IDENTITY;
  for (let i = 0; i < def.maxCount; i++) {
    const p = createParticle(world, pattern, system);
    if (!p) continue;
    p.age = 0;
    p.life = pick(def.life);
    colour(p, def.colour);
    p.scale = pick(def.scale);
    p.rot = pick(def.rotation);
    p.spin = pick(def.spin);
    p.wsz = pick(def.worldScaleZ);
    p.stretch = pick(def.stretch);
    p.tu = pick(def.tileU);
    p.px = S[12]; p.py = S[13]; p.pz = S[14];
    p.vx = system.velocity[0]; p.vy = system.velocity[1]; p.vz = system.velocity[2];
    p.orbit = (i * 6.2831855) / def.maxCount;
    p.tv = pick(def.tileV);
  }
}

/** A trail (0x1402f24e0): while the effect runs a point is dropped Max Particle Count times per
 * Lifespan, the newest one riding on the emitter; each fades in over Fade In Time and out from
 * Fade Out Start Time to Lifespan, and the oldest goes once the one after it is see-through. */
function tickTrail(world, pattern, system, dt) {
  const def = pattern.def;
  const list = pattern.particles;
  if (system.state === 1) {
    pattern.accum += (def.maxCount / def.life) * dt;
    if (pattern.accum > 0) {
      pattern.head = null;
      if (near(world.cam, system.M, def.distance)) {
        pattern.head = particle(world);
        list.push(pattern.head);
      }
      if (list.length < 2) pattern.accum = 0;
      else while (pattern.accum > 0) pattern.accum -= 1;
    }
  }
  for (const p of list) {
    p.px += p.vx * dt; p.py += p.vy * dt; p.pz += p.vz * dt;
    p.age += dt;
    p.a = trailAlpha(def, p.age);
  }
  processes(world, pattern, system, dt);
  const head = pattern.head;
  if (head && system.state === 1) {
    const S = def.space === WORLD ? system.M : IDENTITY;
    const [lx, ly, lz] = def.velocity;
    head.px = S[12]; head.py = S[13]; head.pz = S[14];
    head.vx = S[0] * lx + S[4] * ly + S[8] * lz;
    head.vy = S[1] * lx + S[5] * ly + S[9] * lz;
    head.vz = S[2] * lx + S[6] * ly + S[10] * lz;
    head.r = def.colour[0]; head.g = def.colour[1]; head.b = def.colour[2];
    head.scale = def.width;
    head.life = def.life;
    head.age = Math.max(def.life - pattern.trailAge, 0);         // a new trail grows in
    head.a = Math.max(trailAlpha(def, head.age), EPSILON);
    head.sideX = S[0]; head.sideY = S[1]; head.sideZ = S[2];
    head.texU = -def.texRate * pattern.trailAge;
  } else {
    pattern.head = null;
  }
  if (list.length < 2) {
    if (system.state !== 1 && list.length === 1) release(world, list.pop());
  } else if (list[1].a <= 0) {
    release(world, list.shift());
  }
  pattern.trailAge = system.state === 1 ? pattern.trailAge + dt : 0;
}

/** A trail point's alpha at `age`: faded in, then out (x/0 clamps to 0 or 1, 0/0 counts as 1). */
function trailAlpha(def, age) {
  const fadeOut = Math.max(def.life - def.fadeOutStart, 0);
  return Math.min(unit(age / def.fadeIn), unit((def.life - age) / fadeOut)) * def.colour[3];
}

const unit = (x) => (x < 0 ? 0 : x > 1 ? 1 : x === x ? x : 1);
const pick = (range) => range[0] + (range[1] - range[0]) * Math.random();

/** A pattern's processes, in name order. */
function processes(world, pattern, system, dt) {
  const list = pattern.particles;
  const defs = pattern.def.processes;
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    switch (d.kind) {
      case 'emit':
        emit(world, d, pattern.emitters[i], pattern, system, dt);
        break;
      case 'source': {                             // particles made by the caller (setSource)
        const made = system.state === 1 ? system.source?.(dt, d.props) : null;
        for (const fields of made ?? []) {
          const p = createParticle(world, pattern, system);
          if (!p) break;
          Object.assign(p, fields);
        }
        break;
      }
      case 'alpha':
        for (const p of list) if (p.age > d.delay) p.a += d.rate * dt;
        break;
      case 'alphaInOut':
        for (const p of list) {
          if (p.age <= d.inTime) p.a += d.inRate * dt;
          if (p.age > d.outStart) p.a += d.outRate * dt;
        }
        break;
      case 'dampen': {
        const keep = 1 - Math.min(d.amount * dt, 1);
        for (const p of list) {
          if (p.age > d.delay) {
            p.vx *= keep; p.vy *= keep; p.vz *= keep;
          }
        }
        break;
      }
      case 'accelerate':
        for (const p of list) {
          if (p.age > d.delay) {
            p.vx += d.accel[0] * dt; p.vy += d.accel[1] * dt; p.vz += d.accel[2] * dt;
          }
        }
        break;
      case 'scale':
        for (const p of list) if (p.age > d.delay) p.scale += d.rate * dt;
        break;
      case 'worldScaleZ':
        for (const p of list) if (p.age > d.delay) p.wsz += d.rate * dt;
        break;
      case 'softKill':
        if (system.state === 2) for (const p of list) p.a += d.rate * dt;
        break;
      case 'spring': {                            // pulled towards Target, damped
        const [tx, ty, tz] = d.target;
        for (const p of list) {
          if (p.age > d.delay) {
            p.vx += ((tx - p.px) * d.spring - p.vx * d.damping) * dt;
            p.vy += ((ty - p.py) * d.spring - p.vy * d.damping) * dt;
            p.vz += ((tz - p.pz) * d.spring - p.vz * d.damping) * dt;
          }
        }
        break;
      }
      case 'orient':
        for (const p of list) orient(p);
        break;
    }
  }
}

/** A fountain's spawning this frame (0x1401ea660): one particle each time its count of particles
 * due passes 0, born as far into the frame as that count says. A spawn the camera is too far for
 * (or the pattern too full) is lost. */
function emit(world, e, state, pattern, system, dt) {
  const maxCount = e.maxCount;
  if (!(e.maxSpawn < 1 || state.spawned < maxCount)) return;
  state.accum += e.rate * dt;
  while (state.accum > 0) {
    if (near(world.cam, system.M, e.distance)) {
      const p = createParticle(world, pattern, system);
      if (p) {
        spawn(e, p, state.accum / e.rate, pattern.def.space, system);
        state.spawned++;
        if (maxCount > 0 && state.spawned >= maxCount) return;
      }
    }
    state.accum -= 1;
  }
}

/** A new particle of a running pattern, or null (the effect not running, the pattern full). */
function createParticle(world, pattern, system) {
  if (system.state !== 1) return null;
  const def = pattern.def;
  if (def.maxCount > 0 && pattern.particles.length >= def.maxCount) return null;
  const p = particle(world);
  pattern.particles.push(p);
  if (def.kind === 'recursive' && def.child) {       // 0x1402f1350
    p.child = new System(def.child);
    p.child.start();
  }
  return p;
}

function particle(world) {
  return world.pool.pop()?.init() ?? new Particle();
}

/** A fountain's particle (0x1401ea660, 0x1401ebbc0, 0x1401ecd10, 0x1401ec3a0). */
function spawn(e, p, age, space, system) {
  p.age = age;
  p.life = pick(e.life);
  colour(p, e.colour);
  p.scale = pick(e.scale);
  let x = pick2(e.position, 0), y = pick2(e.position, 1), z = pick2(e.position, 2);
  let vx = pick2(e.velocity, 0), vy = pick2(e.velocity, 1), vz = pick2(e.velocity, 2);
  const M = system.M;
  if (space === WORLD) {                           // spawned in the effect's frame
    const a = x, b = y, c = z;
    x = M[0] * a + M[4] * b + M[8] * c + M[12];
    y = M[1] * a + M[5] * b + M[9] * c + M[13];
    z = M[2] * a + M[6] * b + M[10] * c + M[14];
    const u = vx, v = vy, w = vz;
    vx = M[0] * u + M[4] * v + M[8] * w;
    vy = M[1] * u + M[5] * v + M[9] * w;
    vz = M[2] * u + M[6] * v + M[10] * w;
  }
  p.px = x; p.py = y; p.pz = z;
  const sx = system.velocity[0], sy = system.velocity[1], sz = system.velocity[2];
  p.vx = vx + sx; p.vy = vy + sy; p.vz = vz + sz;
  if (e.spawn === 'model') {
    p.rx = pick2(e.angles, 0); p.ry = pick2(e.angles, 1); p.rz = pick2(e.angles, 2);
    p.wx = pick2(e.turn, 0); p.wy = pick2(e.turn, 1); p.wz = pick2(e.turn, 2);
    if (space === WORLD) turnBy(p, M);
    return;
  }
  p.rot = pick(e.rotation);
  p.spin = pick(e.spin);
  p.wsz = pick(e.worldScaleZ);
  p.stretch = pick(e.stretch);
  p.tu = pick(e.tileU);
  p.tv = pick(e.tileV);
  if (e.spawn === 'directional') {                 // away from the centre, at the same speed
    const ox = space === WORLD ? M[12] : 0, oy = space === WORLD ? M[13] : 0, oz = space === WORLD ? M[14] : 0;
    const dx = x - ox, dy = y - oy, dz = z - oz;
    const d = Math.hypot(dx, dy, dz);
    const k = d > 0 ? Math.hypot(vx, vy, vz) / d : 0;   // (the game: no speed at the centre itself)
    p.vx = dx * k + sx; p.vy = dy * k + sy; p.vz = dz * k + sz;
  }
}

const pick2 = (range, i) => range[0][i] + (range[1][i] - range[0][i]) * Math.random();

function colour(p, range) {
  const c0 = range[0], c1 = range[1];
  const t = Math.random();
  p.r = c0[0] + (c1[0] - c0[0]) * t;
  p.g = c0[1] + (c1[1] - c0[1]) * t;
  p.b = c0[2] + (c1[2] - c0[2]) * t;
  p.a = c0[3] + (c1[3] - c0[3]) * t;
}

const TURN = new Array(16);
const TURNED = new Array(16);

/** A model particle's angles turned on by the effect's rotation (Space World spawn). */
function turnBy(p, M) {
  const R = eulerMatrix(p.rx, p.ry, p.rz, TURN);
  for (let axis = 0; axis < 12; axis += 4) {
    const x = R[axis], y = R[axis + 1], z = R[axis + 2];
    for (let k = 0; k < 3; k++) TURNED[axis + k] = M[k] * x + M[4 + k] * y + M[8 + k] * z;
  }
  anglesOf(p, TURNED[0], TURNED[1], TURNED[2], TURNED[6], TURNED[10]);
}

/** Euler angles of a rotation from its X axis (xx, xy, xz) and the z of its Y and Z axes. */
function anglesOf(p, xx, xy, xz, yz, zz) {
  p.rx = Math.atan2(yz, zz);
  p.ry = Math.asin(Math.min(Math.max(-xz, -1), 1));
  p.rz = Math.atan2(xy, xx);
}

/** Orient Dir Geom (0x1402f2ed0): the model's Y axis along its motion, its Z axis as near its old
 * one as that allows; it stops turning. */
function orient(p) {
  const R = eulerMatrix(p.rx, p.ry, p.rz, TURN);
  const ux = R[8], uy = R[9], uz = R[10];
  const dx = p.vx, dy = p.vy, dz = p.vz;
  const xx = dy * uz - dz * uy, xy = dz * ux - dx * uz, xz = dx * uy - dy * ux;    // X = dir x up
  const zx = xy * dz - xz * dy, zy = xz * dx - xx * dz, zz = xx * dy - xy * dx;    // Z = X x dir
  const lx = Math.hypot(xx, xy, xz), ld = Math.hypot(dx, dy, dz), lz = Math.hypot(zx, zy, zz);
  if (lx < EPSILON || ld < EPSILON || lz < EPSILON) anglesOf(p, 1, 0, 0, 0, 1);
  else anglesOf(p, xx / lx, xy / lx, xz / lx, dz / ld, zz / lz);
  p.wx = 0; p.wy = 0; p.wz = 0;
}

function near(cam, M, distance) {
  const dx = M[12] - cam.ex, dy = M[13] - cam.ey, dz = M[14] - cam.ez;
  return dx * dx + dy * dy + dz * dz < distance * distance;
}

function copy16(from, to) {
  for (let i = 0; i < 16; i++) to[i] = from[i];
}

function setColour(to, [r, g, b, a = 1]) {
  to[0] = r; to[1] = g; to[2] = b; to[3] = a;
}

/** What start() gives for an effect the data doesn't have: does nothing, already finished. */
const NO_EFFECT = Object.freeze({
  setMatrix() {}, setScale() {}, setColor() {}, setVelocity() {}, setSource() {}, stop() {}, finished: true,
});

/** A started effect. */
class PfxHandle {
  #world;
  #system;

  constructor(world, system) {
    this.#world = world;
    this.#system = system;
  }

  /** Where it is now: a 4x4 matrix in the game's axes, stored like three.js's. */
  setMatrix(matrix) {
    copy16(matrix, this.#system.M);
  }

  /** Its size: its quads' and models' (1 as made). */
  setScale(scale) {
    this.#system.scale = scale;
  }

  /** A tint [r, g, b, a] (0..1) on all of it. */
  setColor(color) {
    setColour(this.#system.color, color);
  }

  /** Where a source emitter's particles come from (a car's spray): fn(dt, the emitter's data
   * properties) returns particles' fields (pfx.js Particle: px.., vx.., age, life, scale...). */
  setSource(fn) {
    this.#system.source = fn;
  }

  /** A velocity [x, y, z] (m/s, game axes) its new particles get on top of their own (a broken
   * prop's, for its Impact effect). */
  setVelocity(velocity) {
    [this.#system.velocity[0], this.#system.velocity[1], this.#system.velocity[2]] = velocity;
  }

  /** Soft: no new particles, the others live out (Soft Kill Fade fades them); hard: gone now. */
  stop(soft = true) {
    const system = this.#system;
    if (!soft) kill(this.#world, system);
    else if (system.state === 1) system.state = 2;
  }

  /** Nothing left to draw and nothing more to come. */
  get finished() {
    return this.#system.state === 0;
  }
}

/** The particle effects of a scene (one per race): started, run and drawn each frame. */
export class PfxWorld {
  /** library: loadPfx()'s; scene: where its meshes go; environment: the sky cube map the shiny
   * models reflect (the crates' bubbles, the shield, the disco ball), if there is one. */
  constructor(library, scene, { environment = null } = {}) {
    this.library = library;
    this.systems = [];               // the running effects
    this.pool = [];                  // particles to reuse
    this.clock = 0;                  // seconds, for the models' sliding textures
    this.group = new THREE.Group();
    this.group.name = 'pfx';
    scene.add(this.group);
    this.quads = new QuadLayers(this.group);
    this.models = new GeomBatches(this.group, library, environment);
    // the camera in the game's axes: eye, forward, and the upright right and up of its quads
    this.cam = { ex: 0, ey: 0, ez: 0, fx: 0, fy: 1, fz: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 0, uz: 1 };
  }

  /** Starts the effect `name` at { matrix } (a 4x4 matrix in the game's axes, stored like
   * three.js's) or following { follow: () => matrix }; options { scale, color: [r, g, b, a],
   * velocity: [x, y, z] }. Returns its handle (one that does nothing for an unknown effect). */
  start(name, where = {}, options = {}) {
    const def = this.library.system(name);
    if (!def) return NO_EFFECT;
    const system = new System(def);
    if (where.follow) system.follow = where.follow;
    else if (where.matrix) copy16(where.matrix, system.M);
    system.scale = options.scale ?? 1;
    if (options.color) setColour(system.color, options.color);
    if (options.velocity) [system.velocity[0], system.velocity[1], system.velocity[2]] = options.velocity;
    system.start();
    this.systems.push(system);
    return new PfxHandle(this, system);
  }

  /** One frame: every effect runs on by dt seconds (the ones that end are let go), then the
   * picture is built for `camera`. */
  update(dt, camera) {
    this.clock += dt;
    this.#camera(camera);
    for (const system of this.systems) {
      if (system.follow) {
        const m = system.follow();
        if (m) copy16(m, system.M);
      }
      tickSystem(this, system, dt);
    }
    let n = 0;
    for (const system of this.systems) if (system.state !== 0) this.systems[n++] = system;
    this.systems.length = n;
    this.quads.begin();
    this.models.begin();
    for (const system of this.systems) this.#draw(system);
    this.quads.finish();
    this.models.finish(this.clock);
  }

  #draw(system) {
    for (const pattern of system.patterns) {
      switch (pattern.def.kind) {
        case 'quad':
        case 'orbit':
          this.quads.quads(pattern, system, this.cam);
          break;
        case 'trail':
          this.quads.trail(pattern, system, this.cam);
          break;
        case 'geom':
          this.models.draw(pattern, system, this.cam);
          break;
        case 'recursive':
          for (const p of pattern.particles) if (p.child) this.#draw(p.child);
          break;
      }
    }
  }

  /** The camera's eye and axes in the game's axes (the scene's (x, y, z) is the game's (-x, z, y)),
   * and the quads' upright basis (0x1402eaa40): right level, up square to it and the view; the
   * camera's own right and up when it looks straight up or down. */
  #camera(camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const c = this.cam;
    c.ex = -e[12]; c.ey = e[14]; c.ez = e[13];
    let fx = e[8], fy = -e[10], fz = -e[9];        // it looks down its -Z
    const l = Math.hypot(fx, fy, fz) || 1;
    fx /= l; fy /= l; fz /= l;
    c.fx = fx; c.fy = fy; c.fz = fz;
    const upZ = e[5];
    if (Math.abs(upZ) > 0.001) {
      const s = Math.sign(upZ);
      const h = Math.hypot(fx, fy) || 1;
      const rx = (s * fy) / h, ry = (-s * fx) / h;
      c.rx = rx; c.ry = ry; c.rz = 0;
      c.ux = ry * fz; c.uy = -rx * fz; c.uz = rx * fy - ry * fx;     // right x forward
    } else {
      c.rx = -e[0]; c.ry = e[2]; c.rz = e[1];
      c.ux = -e[4]; c.uy = e[6]; c.uz = e[5];
    }
  }

  /** Every effect's materials and model meshes made now, so the race can compile their shaders
   * before it starts (race/warm-up.js) rather than when an effect first shows (a hitch). */
  prepare() {
    const seen = new Set();
    const visit = (def) => {
      if (!def || seen.has(def)) return;
      seen.add(def);
      for (const pattern of def.patterns) {
        if (pattern.kind === 'quad' || pattern.kind === 'orbit' || pattern.kind === 'trail') this.quads.prepare(pattern);
        else if (pattern.kind === 'geom') this.models.prepare(pattern.model);
        visit(pattern.child);
      }
    };
    for (const name of Object.keys(this.library.trees)) visit(this.library.system(name));
  }

  /** Every effect gone. */
  clear() {
    for (const system of this.systems) kill(this, system);
    this.systems.length = 0;
    this.quads.clear();
    this.models.begin();
    this.models.finish(this.clock);
  }

  /** Everything gone and its GPU resources released (the library's textures and models stay). */
  dispose() {
    this.clear();
    this.group.removeFromParent();
    this.quads.dispose();
    this.models.dispose();
  }
}
