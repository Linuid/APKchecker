// The fireworks of the Credits screen, run the way the game runs its particle effects (read from
// its code) on the game's own effects Fireworks/LargeA, LargeB and MedA (effects/fireworks.json,
// made by 9_web_assets.py).
//
// An effect is a few patterns: textured squares facing the camera, added onto the picture. Each
// pattern's processes run in turn every frame, once the effect is older than the pattern's start
// delay:
//   emit              spawns Spawn Per Second particles (up to Max Spawn Count) at a random
//                     point of a box, with a random velocity, colour, size, life, spin and
//                     stretch; a directional emitter points the velocity away from the effect's
//                     centre, through the spawn point, at the same speed
//   dampenVelocity    velocity *= 1 - min(amount * dt, 1)     } on particles older than the
//   accelerate        velocity += acceleration * dt           } process's start delay
//   scale / alpha     size or opacity += rate * dt            }
// Before that, particles move by their velocity, age and spin; a particle is gone once older
// than its life or with a negative size or opacity. Squares are `size` from their centre to
// each side; a moving one is stretched along its motion by stretch * (corner . velocity).
// The simulation keeps the game's axes (Z up); drawing turns them into the scene's (Y up).
import * as THREE from 'three';

const MAX_QUADS = 2048;               // per texture: far more than the credits ever show at once
const DEGREES = Math.PI / 180;        // the data's rotations are in degrees
const NEAR_FADE = [2, 4];             // a pattern's Near Fade Min / Max: closer than 2 m is hidden
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

const lerp = (a, b, t) => a + (b - a) * t;
const between = ([min, max]) => lerp(min, max, Math.random());

export class Fireworks {
  /** The effects and textures, loaded. */
  static async load() {
    const response = await fetch('assets/effects/fireworks.json');
    if (!response.ok) throw new Error(`fireworks.json: ${response.status}`);
    const info = await response.json();
    const names = [...new Set(Object.values(info.effects).flatMap((e) => e.patterns.map((p) => p.texture)))];
    const loader = new THREE.TextureLoader();
    const textures = await Promise.all(names.map((name) => loader.loadAsync(`assets/effects/${name}.png`)));
    return new Fireworks(info, Object.fromEntries(names.map((name, i) => [name, textures[i]])));
  }

  constructor(info, textures) {
    this.effects = info.effects;
    this.credits = info.credits;     // where the Credits screen sets them off
    this.systems = new Map();        // running effects, by where they were started
    this.group = new THREE.Group();
    this.batches = {};               // one mesh per texture
    for (const [name, texture] of Object.entries(textures)) {
      texture.colorSpace = THREE.NoColorSpace;          // the game's colours, as the scene's
      this.batches[name] = batch(texture);
      this.group.add(this.batches[name].mesh);
    }
  }

  /** Sets off `effect` at `position` (the game's coordinates). `key` names the launcher: one
   * started again begins anew, its sparks still flying. */
  start(key, effect, position) {
    const def = this.effects[effect];
    const running = this.systems.get(key);
    const patterns = def.patterns.map((pattern, i) => ({
      def: pattern,
      particles: running?.def === def ? running.patterns[i].particles : [],
      emitters: pattern.processes.map(() => ({ count: 0, due: 0 })),
    }));
    this.systems.set(key, { def, position, time: 0, patterns });
  }

  /** Every effect gone at once. */
  clear() {
    this.systems.clear();
    for (const b of Object.values(this.batches)) b.mesh.geometry.setDrawRange(0, 0);
  }

  get active() {
    return this.systems.size > 0;
  }

  /** One frame: move everything on by dt seconds and rebuild the squares for `camera`. */
  update(dt, camera) {
    for (const [key, system] of this.systems) {
      system.time += dt;
      let alive = system.time < system.def.duration;
      for (const pattern of system.patterns) {
        tickPattern(pattern, system, dt);
        if (pattern.particles.length) alive = true;
      }
      if (!alive) this.systems.delete(key);
    }
    this.#draw(camera);
  }

  #draw(camera) {
    const m = camera.matrixWorld.elements;
    const right = [m[0], m[1], m[2]];
    const up = [m[4], m[5], m[6]];
    const forward = [-m[8], -m[9], -m[10]];
    const eye = [m[12], m[13], m[14]];
    for (const b of Object.values(this.batches)) b.count = 0;
    for (const system of this.systems.values()) {
      for (const { def, particles } of system.patterns) {
        const b = this.batches[def.texture];
        for (const p of particles) {
          if (b.count === MAX_QUADS) break;
          quad(b, p, def.maxStretch ?? Infinity, right, up, forward, eye);
        }
      }
    }
    for (const b of Object.values(this.batches)) {
      const geometry = b.mesh.geometry;
      geometry.setDrawRange(0, b.count * 6);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    }
  }
}

/** A mesh of up to MAX_QUADS squares with one texture, added onto the picture (the patterns'
 * Blend Mode, Additive), unfogged and not hiding what is behind. */
function batch(texture) {
  const geometry = new THREE.BufferGeometry();
  const uv = new Float32Array(MAX_QUADS * 8);
  const index = new Uint16Array(MAX_QUADS * 6);
  for (let q = 0; q < MAX_QUADS; q++) {
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], q * 8);
    index.set([0, 1, 2, 0, 2, 3].map((v) => v + q * 4), q * 6);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 12), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 16), 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    map: texture, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;       // its squares move every frame
  return { mesh, count: 0 };
}

function tickPattern(pattern, system, dt) {
  if (system.time <= pattern.def.startDelay) return;
  const particles = pattern.particles;
  for (const p of particles) {
    for (let i = 0; i < 3; i++) p.pos[i] += p.vel[i] * dt;
    p.age += dt;
    p.rot += p.spin * dt;
  }
  pattern.def.processes.forEach((process, i) => {
    if (process.type === 'emit') emit(process, pattern.emitters[i], particles, system, dt);
    else tickProcess(process, particles, dt);
  });
  pattern.particles = particles.filter((p) => p.age <= p.life && p.color[3] >= 0 && p.size >= 0);
}

function emit(e, state, particles, system, dt) {
  if (e.maxSpawnCount > 0 && state.count >= e.maxSpawnCount) return;
  state.due += e.spawnPerSecond * dt;
  while (state.due > 0) {
    const r = Math.random();
    const color = e.color[0].map((c, i) => lerp(c, e.color[1][i], r) / 255);
    const offset = [0, 1, 2].map((i) => between([e.position[0][i], e.position[1][i]]));
    let vel = [0, 1, 2].map((i) => between([e.velocity[0][i], e.velocity[1][i]]));
    if (e.directional) {                       // outwards from the centre, at the same speed
      const speed = Math.hypot(...vel);
      const length = Math.hypot(...offset);
      vel = offset.map((v) => (length > 0 ? (v / length) * speed : 0));
    }
    particles.push({
      pos: offset.map((v, i) => v + system.position[i]),
      vel,
      color,
      size: between(e.scale),
      age: state.due / e.spawnPerSecond,       // born this far into the frame
      life: between(e.lifespan),
      rot: between(e.rotation) * DEGREES,
      spin: between(e.angularVelocity) * DEGREES,
      stretch: between(e.stretch),
    });
    state.count++;
    if (e.maxSpawnCount > 0 && state.count >= e.maxSpawnCount) break;
    state.due -= 1;
  }
}

function tickProcess(process, particles, dt) {
  const { type, startDelay } = process;
  const keep = type === 'dampenVelocity' ? 1 - Math.min(process.amount * dt, 1) : 1;
  for (const p of particles) {
    if (p.age <= startDelay) continue;
    if (type === 'dampenVelocity') for (let i = 0; i < 3; i++) p.vel[i] *= keep;
    else if (type === 'accelerate') for (let i = 0; i < 3; i++) p.vel[i] += process.acceleration[i] * dt;
    else if (type === 'scale') p.size += process.rate * dt;
    else if (type === 'alpha') p.color[3] += process.rate * dt;
  }
}

/** A particle's square, facing the camera: the game's (x, y, z) is the scene's (-x, z, y). */
function quad(b, p, maxStretch, right, up, forward, eye) {
  const pos = [-p.pos[0], p.pos[2], p.pos[1]];
  const vel = [-p.vel[0], p.vel[2], p.vel[1]];
  const depth = dot3(pos, forward) - dot3(eye, forward);
  const fade = Math.min(Math.max((depth - NEAR_FADE[0]) / (NEAR_FADE[1] - NEAR_FADE[0]), 0), 1);
  if (fade <= 0) return;
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const r = [0, 1, 2].map((i) => (right[i] * cos + up[i] * sin) * p.size);
  const u = [0, 1, 2].map((i) => (up[i] * cos - right[i] * sin) * p.size);
  // the direction it moves in across the picture
  const along = dot3(vel, forward);
  const across = vel.map((v, i) => v - along * forward[i]);
  const length2 = dot3(across, across);
  const dir = length2 > 1.19209e-7 ? across.map((v) => v / Math.sqrt(length2)) : across;
  const positions = b.mesh.geometry.attributes.position.array;
  const colors = b.mesh.geometry.attributes.color.array;
  const alpha = Math.min(p.color[3], 1) * fade;
  CORNERS.forEach(([cx, cy], k) => {
    const offset = [0, 1, 2].map((i) => cx * r[i] + cy * u[i]);
    const stretch = Math.min(Math.max(dot3(offset, vel) * p.stretch, -maxStretch), maxStretch);
    const v = (b.count * 4 + k);
    for (let i = 0; i < 3; i++) positions[v * 3 + i] = pos[i] + offset[i] + dir[i] * stretch;
    colors.set([p.color[0], p.color[1], p.color[2], alpha], v * 4);
  });
  b.count++;
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
