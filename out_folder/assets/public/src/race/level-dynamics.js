// The level's own moving, pushing and scripted things (tracks/<id>.json `dynamics`, made by
// tools/web_dynamics.py from the level's race project), run the way the game runs them
// (PurpleWindowsStore.exe; S\specs3\level-dynamics.md has the addresses). Game axes: X right,
// Y forward, Z up; the scene's are (-x, z, y).
// - Force affectors (VuRectangularDirectionalForceAffectorEntity, step callback 0x1400aa2f0): each
//   physics step a body whose centre is inside the box and that goes slower than Max Speed along the
//   box's Y axis gets Acceleration g (of its own gravity) along that axis. Red Planet's whole level is
//   inside one pushing up at 0.6 g (its low gravity: 0.4 g left), Fire & Ice's lifts push at 5 to 20 g
//   (up to 30 m/s), the lava geysers at 7 g, the levels' "ceilings" at 8 g. Here: the cars this
//   browser drives (in their physics step) and the barrels (race/breakables.js's dynamic props).
// - The script graph: a node's output plug calls the input plugs wired to it at once, passing the
//   car that set it off (the game's VuParams). Delays and multi-delays count down every frame
//   (0x140211330, 0x1402124e0), random triggers pick by weight (0x140213ea0), sequencers,
//   capacitors, once-per-lap and one-shot filters pass calls on (0x140210a20, 0x140215eb0,
//   0x140088c20, 0x14020ff40). Trigger planes and boxes (manager 0x1401e93a0) test every racer as a
//   sphere (its box's middle, radius half its width) from where it was last frame to where it is:
//   crossing a plane from its +Y side fires OnEnter, from the other side OnExit (0x1401fb3d0);
//   getting into a box OnEnter, out of it OnExit (0x1401fb930). Every racer is an "Any Racer"; the
//   player of this browser is also the "Local Racer" (0x14002d124).
// - Motions move what they are given (a prop, a pfx, a crate): keyframe paths (Linear, Cubic,
//   Cubic Euler, Spline; level-motion.js; tick 0x1401f98e0) and turning (0x1401faf00). A moved
//   static prop's collision moves with it: a kinematic body in the physics, and the rays the cars'
//   suspension casts see it (the sailing boats, SwampB's temple door).
// - Animated props play clips (PlayAnimation 0x14022a760: from Start Time, at Time Factor, looping or
//   not, blending over Blend Time), fire OnAnimStart / OnAnimDone / OnAnimLoop, and are shown and
//   hidden. Attachments (0x1402ce560) stick props, effects, sounds and breakable bodies to a bone.
// - Springs (the turtles, 0x1400b32e0): a car touching one gets its speed along the spring's Z set
//   to Vertical Speed, OnSprung fires, and the spring rests for Reset Time. Car effects (the lava
//   geysers' LavaBurn, SwampB's fires; 0x1400a4990): a car touching the shape gets the effect, again
//   after Repeat Delay. Breakables that fly (the bats and seagulls, 0x1400a3460 / 0x1400a37b0) break
//   on a car as the scenery's breakables do; the ragdoll NPCs (lava guys, yetis; 0x1400a1130 /
//   0x1400a05c0) stand solid until a car hits one faster than its threshold. Touching either counts
//   for the car's own contact rules too (0x140027100: TNT crashes it, ice shatters; as
//   race/breakables.js's props).
// Everything runs on the race's time (update(dt) from Race#update): nothing moves while the race is
// paused. What moves a car (forces, springs, speed penalties, burns) only moves the cars this
// browser drives; what is only seen (bats flying, boats sailing, geysers, fireworks, an NPC's fall)
// runs here for every car, in every browser.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CollisionMesh } from '../physics/collision.js';
import { KeyframeCurve, axisAngle, quaternionOf, rotation } from './level-motion.js';
import { compose, fromScene, multiply, toScene } from './space.js';

const TRIGGER_TYPES = ['<none>', 'Any Jet Ski', 'Local Racer', 'Any Racer', 'Camera'];   // 0x1400075c0: bit = 1 << index
const LOCAL_RACER = 1 << 2;
const ANY_RACER = 1 << 3;
const EPSILON = 1.1920929e-7;
const FLT_EPSILON = EPSILON;
const KINEMATIC = 2;                  // Bullet's CF_KINEMATIC_OBJECT
const DISABLE_DEACTIVATION = 4;
const MARGIN = 0.02;                  // m: a car's box grown by this for touching (as breakables.js)
const MAX_DEPTH = 64;                 // plug calls deep at most (a web-only guard against loops)
const NO_PARAMS = Object.freeze({});
const IDENTITY16 = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const ONE = Object.freeze([1, 1, 1]);

/** Loads the models a track's dynamics draw (tracks/props/*.glb): { info, files }. */
export async function loadDynamics(info) {
  if (!info?.nodes?.length) return { info: null, files: new Map() };
  const used = new Set();
  for (const n of info.nodes) {
    if (n.file) used.add(n.file);
    for (const part of n.parts ?? []) if (part.file) used.add(part.file);
  }
  const loader = new GLTFLoader();
  const files = new Map();
  await Promise.all([...used].map((file) => loader.loadAsync(`assets/${file}`)
    .then((gltf) => files.set(file, gltf))
    .catch((error) => console.warn(`level dynamics: ${file}`, error))));
  return { info, files };
}

export class LevelDynamics {
  /** race: the Race (its world, track, racers, pfx, sounds, crates...); loaded: loadDynamics's. */
  constructor(race, loaded) {
    this.race = race;
    this.world = race.world;
    this.info = loaded?.info ?? null;
    this.files = loaded?.files ?? new Map();
    this.group = new THREE.Group();
    this.group.name = 'LevelDynamics';
    race.track.scene.add(this.group);
    this.mixer = new THREE.AnimationMixer(this.group);
    this.clips = new Map();            // file|clip|loop -> AnimationClip
    this.actions = new Map();          // AnimationAction -> prop node
    this.instigators = new Map();      // racer -> { racer, prev, cur, r0, r1, mask }
    this.triggers = [];                // the active trigger nodes
    this.triggering = false;
    this.pendingTriggers = [];         // [node, on] asked for while the triggers were tested
    this.ticking = new Set();          // delays and multi-delays counting
    this.motions = new Set();          // active motions
    this.forces = [];
    this.solids = [];                  // kinematic bodies: { node, mesh, body, centre, radius, parked }
    this.pendingBreaks = [];
    this.preGameDone = false;
    this.depth = 0;
    this.stats = { fired: 0, triggers: 0, pushes: 0, props: 0, springs: 0, burns: 0, breaks: 0, explosions: 0 };
    this.nodes = [];
    if (!this.info) return;
    const convert = race.track.material ?? ((m) => m);
    for (const gltf of this.files.values()) {
      gltf.scene.traverse((node) => {
        if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map((m) => convert(m, false)) : convert(node.material, false);
      });
    }
    this.nodes = this.info.nodes.map((data, index) => makeNode(this, data, index));
    for (const node of this.nodes) node.link?.();
    this.attaches = this.nodes.filter((n) => n instanceof AttachNode).sort((a, b) => a.depth() - b.depth());
    this.forces = this.nodes.filter((n) => n instanceof ForceNode);
    this.contacts = this.nodes.filter((n) => n.touchTest);
    this.#installHooks();
    // the game starting (each entity's onGameInitialize, then the project's OnProjectInitialized)
    for (const node of this.nodes) node.start?.();
    for (const node of this.nodes) if (node instanceof InitNode) node.fire('Trigger');
    this.#attach();
    this.#place(true);
    this.mixer.addEventListener('finished', (event) => {
      const node = this.actions.get(event.action);
      if (node && node.action === event.action) node.fire('OnAnimDone', node.animParams);
    });
    this.mixer.addEventListener('loop', (event) => {
      const node = this.actions.get(event.action);
      if (node && node.action === event.action) node.fire('OnAnimLoop', node.animParams);
    });
  }

  /** Calls the input plugs wired to a node's output plug. */
  fire(node, plug, params = NO_PARAMS) {
    const targets = node.data.o?.[plug];
    if (!targets) return;
    if (this.depth >= MAX_DEPTH) {
      if (!this.warned) console.warn('level dynamics: plug calls too deep at', node.data.n, plug);
      this.warned = true;
      return;
    }
    this.depth++;
    this.stats.fired++;
    try {
      for (const [index, input] of targets) this.nodes[index]?.input(input, params);
    } finally {
      this.depth--;
    }
  }

  // ---- each frame ---------------------------------------------------------------------------------

  /** One frame of the race (before the physics steps): the script's time, the triggers, what cars
   * touch, the motions and the clips, then everything drawn and placed where it now is. */
  update(dt) {
    if (!this.info || !(dt > 0)) return;
    const phase = this.race.phase;
    if (!this.preGameDone && (phase === 'countdown' || phase === 'racing' || phase === 'finished')) {
      this.preGameDone = true;                        // the race's OnPreGameEnter (0x14015daf0)
      for (const node of this.nodes) if (node instanceof PreGameNode) node.fire('Trigger');
    }
    for (const node of [...this.ticking]) node.tick(dt);
    this.#instigators();
    this.#triggers();
    for (const node of this.contacts) node.touchTest(dt);
    for (const node of [...this.motions]) node.tick(dt);
    this.mixer.update(dt);
    this.#attach();
    this.#place(false);
  }

  /** Every racer as the trigger manager sees it: last frame's and this frame's centre and radius. */
  #instigators() {
    const seen = new Set();
    for (const racer of this.race.racers) {
      if (racer.gone || !racer.physics) continue;
      seen.add(racer);
      const car = racer.physics;
      const p = car.current.p;
      const radius = car.halfExtents[0];
      const mask = ANY_RACER | (racer === this.race.player && !racer.remote ? LOCAL_RACER : 0);
      let inst = this.instigators.get(racer);
      if (!inst) {
        inst = { racer, prev: [...p], cur: [...p], r0: radius, r1: radius, mask };
        this.instigators.set(racer, inst);
      } else {
        for (let i = 0; i < 3; i++) { inst.prev[i] = inst.cur[i]; inst.cur[i] = p[i]; }
        inst.r0 = inst.r1;
        inst.r1 = radius;
      }
      inst.mask = mask;
    }
    for (const racer of [...this.instigators.keys()]) if (!seen.has(racer)) this.instigators.delete(racer);
  }

  #triggers() {
    this.triggering = true;
    for (const node of this.triggers) {
      for (const inst of this.instigators.values()) if (node.bit & inst.mask) node.test(inst);
    }
    this.triggering = false;
    const pending = this.pendingTriggers;
    this.pendingTriggers = [];
    for (const [node, on] of pending) this.setTrigger(node, on);
  }

  /** A trigger added to or taken off the manager's list (deferred while it tests, as the game's). */
  setTrigger(node, on) {
    if (this.triggering) {
      this.pendingTriggers.push([node, on]);
      return;
    }
    const i = this.triggers.indexOf(node);
    if (on && i < 0) this.triggers.push(node);
    else if (!on && i >= 0) this.triggers.splice(i, 1);
  }

  /** The attachments, parents first: each attached child where its parent's bone is. */
  #attach() {
    this.frame = (this.frame ?? 0) + 1;
    for (const node of this.attaches) node.update();
  }

  /** What is drawn and what collides, where the nodes now are. */
  #place(jump) {
    for (const node of this.nodes) if (node.dirty || jump) node.place?.(jump);
  }

  // ---- forces --------------------------------------------------------------------------------------

  /** The car's physics step (car.onStep, the cars this browser drives): the force affectors' push. */
  #pushCar(car) {
    if (!this.forces.length) return;
    const g = -this.world.gravity[2] * (car.gravityFactor ?? 1);     // the body's own gravity
    for (const f of this.forces) {
      if (!f.active) continue;
      const k = f.push(car.P, car.V, g * car.mass);
      if (k === null) continue;
      car.F[0] += k[0]; car.F[1] += k[1]; car.F[2] += k[2];
      this.stats.pushes++;
    }
  }

  /** After each physics step: the barrels (dynamic props) in a force affector, pushed for the next. */
  #pushProps() {
    const items = this.race.breakables?.dynamic;
    if (!items?.length || !this.forces.length) return;
    const g = -this.world.gravity[2];
    for (const item of items) {
      const body = item.body;
      if (!body || !body.isActive()) continue;
      const o = body.getWorldTransform().getOrigin();
      const v = body.getLinearVelocity();
      const P = [o.x(), o.y(), o.z()];
      const V = [v.x(), v.y(), v.z()];
      for (const f of this.forces) {
        if (!f.active) continue;
        const k = f.push(P, V, g * (item.kind?.body?.mass ?? 100));
        if (k) body.applyCentralForce(this.world.vector(0, k[0], k[1], k[2]));
      }
    }
  }

  #installHooks() {
    this.carHooks = [];
    for (const racer of this.race.racers) {
      const car = racer.physics;
      if (!car) continue;
      const before = car.onStep;
      const hook = (h) => {
        before?.(h);
        this.#pushCar(car, h);
      };
      car.onStep = hook;
      this.carHooks.push({ car, hook, before });
    }
    this.stepHook = () => {
      this.#pushProps();
      this.#afterStep();
    };
    this.world.stepHooks.add(this.stepHook);
    if (this.solids.length) {
      const own = this.world.raycast;
      this.ownRaycast = own;
      this.raycastOwned = Object.prototype.hasOwnProperty.call(this.world, 'raycast');
      this.raycastHook = (ox, oy, oz, dx, dy, dz, length, frontOnly = false) => {
        const hit = own.call(this.world, ox, oy, oz, dx, dy, dz, length, frontOnly);
        return this.#raycast(hit, ox, oy, oz, dx, dy, dz, length, frontOnly);
      };
      this.world.raycast = this.raycastHook;
    }
  }

  /** The moving solids hit by a ray too (the cars' suspension on a boat's deck): the nearest hit. */
  #raycast(hit, ox, oy, oz, dx, dy, dz, length, frontOnly) {
    let best = hit;
    for (const s of this.solids) {
      if (s.parked) continue;
      const W = s.node.W;
      // the ray's closest approach to the solid's bounding sphere
      const cx = W[0] * s.centre[0] + W[4] * s.centre[1] + W[8] * s.centre[2] + W[12];
      const cy = W[1] * s.centre[0] + W[5] * s.centre[1] + W[9] * s.centre[2] + W[13];
      const cz = W[2] * s.centre[0] + W[6] * s.centre[1] + W[10] * s.centre[2] + W[14];
      const reach = best ? best.t : length;
      const t = Math.max(0, Math.min(reach, (cx - ox) * dx + (cy - oy) * dy + (cz - oz) * dz));
      const ex = ox + dx * t - cx; const ey = oy + dy * t - cy; const ez = oz + dz * t - cz;
      if (ex * ex + ey * ey + ez * ez > s.radius * s.radius) continue;
      // into the solid's own frame (W is unscaled: its inverse is its transpose)
      const px = ox - W[12]; const py = oy - W[13]; const pz = oz - W[14];
      const lo = [W[0] * px + W[1] * py + W[2] * pz, W[4] * px + W[5] * py + W[6] * pz, W[8] * px + W[9] * py + W[10] * pz];
      const ld = [W[0] * dx + W[1] * dy + W[2] * dz, W[4] * dx + W[5] * dy + W[6] * dz, W[8] * dx + W[9] * dy + W[10] * dz];
      const h = s.mesh.raycast(lo[0], lo[1], lo[2], ld[0], ld[1], ld[2], reach, frontOnly);
      if (!h) continue;
      const n = h.normal;
      best = {
        t: h.t, triangle: -1, surface: h.surface,
        normal: [W[0] * n[0] + W[4] * n[1] + W[8] * n[2], W[1] * n[0] + W[5] * n[1] + W[9] * n[2], W[2] * n[0] + W[6] * n[1] + W[10] * n[2]],
        grip: this.world.grip[h.surface] ?? 0,
      };
    }
    return best;
  }

  /** A solid for a node's shapes (triangles in its own frame): a kinematic Bullet body the physics
   * moves it with, and a mesh for the rays. */
  solid(node, shapes, owner = null) {
    const V = []; const I = []; const S = [];
    for (const shape of shapes) {
      if (!shape?.v || !shape.i) continue;
      const base = V.length / 3;
      for (const v of shape.v) V.push(v);
      for (const i of shape.i) I.push(i + base);
      const names = shape.surfaces ?? [shape.surface];
      for (let t = 0; t < shape.i.length / 3; t++) S.push(this.#surface(names[shape.s ? shape.s[t] : 0]));
    }
    if (!I.length) return null;
    const mesh = new CollisionMesh(new Float32Array(V), new Uint32Array(I), new Uint8Array(S));
    const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < V.length; k += 3) {
      for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], V[k + c]); hi[c] = Math.max(hi[c], V[k + c]); }
    }
    const centre = [0, 1, 2].map((c) => (lo[c] + hi[c]) / 2);
    const radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 0.01;
    const { Ammo } = this.world;
    const triangles = this.world.keep(new Ammo.btTriangleMesh(true, false));
    const [a, b, c] = [1, 2, 3].map((slot) => this.world.v[slot]);
    for (let t = 0; t < I.length; t += 3) {
      const i = I[t] * 3; const j = I[t + 1] * 3; const k = I[t + 2] * 3;
      a.setValue(V[i], V[i + 1], V[i + 2]);
      b.setValue(V[j], V[j + 1], V[j + 2]);
      c.setValue(V[k], V[k + 1], V[k + 2]);
      triangles.addTriangle(a, b, c, false);
    }
    const shape = this.world.keep(new Ammo.btBvhTriangleMeshShape(triangles, true, true));
    const body = this.world.addBody(0, shape, this.world.vector(1, 0, 0, 0), 'track');
    body.setCollisionFlags(body.getCollisionFlags() | KINEMATIC);
    body.setActivationState(DISABLE_DEACTIVATION);
    if (owner) this.world.own(body, owner);
    this.transform ??= this.world.keep(new Ammo.btTransform());
    this.rotationQ ??= this.world.keep(new Ammo.btQuaternion(0, 0, 0, 1));
    const solid = { node, mesh, body, centre, radius, parked: false, lo, hi };
    this.solids.push(solid);
    return solid;
  }

  /** Puts a solid where its node is; jump: there at once (no sweep from where it was). */
  placeSolid(solid, jump) {
    const W = solid.node.W;
    const t = this.transform;
    t.setIdentity();
    t.setOrigin(this.world.vector(0, W[12], W[13], W[14]));
    const q = quaternionOf(W, TMP_Q);
    this.rotationQ.setValue(q[0], q[1], q[2], q[3]);
    t.setRotation(this.rotationQ);
    solid.body.getMotionState().setWorldTransform(t);
    if (jump) {
      solid.body.setWorldTransform(t);
      solid.body.setInterpolationWorldTransform(t);
    }
  }

  parkSolid(solid, parked) {
    if (!solid || solid.parked === parked) return;
    solid.parked = parked;
    this.world.park(solid.body, parked);
    if (!parked) this.placeSolid(solid, true);
  }

  /** A surface's index in the track's list (the grip and the wheels' effects read it by index). */
  #surface(name = '<none>') {
    const names = this.race.track.info.collision.surfaces;
    let i = names.indexOf(name);
    if (i < 0) {
      i = names.length;
      names.push(name);
      this.world.grip[i] = this.race.physicsData?.surfaces?.[name] ?? 0.5;
    }
    return i;
  }

  /** A break the physics' contacts asked for (a car into a ragdoll NPC faster than it holds): the
   * car's motion from before the step given back, as if it had not bounced. */
  #afterStep() {
    if (!this.pendingBreaks.length) return;
    const pending = this.pendingBreaks;
    this.pendingBreaks = [];
    for (const { node, racer, V, W } of pending) {
      if (node.broken) continue;
      racer.physics.kick((v, w) => { for (let i = 0; i < 3; i++) { v[i] = V[i]; w[i] = W[i]; } });
      node.smashed(racer, V);
    }
  }

  asksBreak(node, racer, V, W) {
    if (!this.pendingBreaks.some((p) => p.node === node)) this.pendingBreaks.push({ node, racer, V, W });
  }

  // ---- the racers' boxes -----------------------------------------------------------------------------

  /** A racer's collision box now (its box's middle, axes and half extents), grown to cover its
   * motion over the last frame; with its velocity. */
  carBox(racer, dt, out = { c: [0, 0, 0], a: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], e: [0, 0, 0], V: [0, 0, 0] }) {
    const car = racer.physics;
    const p = car.current.p;
    const R = rotation(car.current.q, TMP_R);
    const V = out.V;
    if (racer.remote) {
      const h = this.world.fixedStep;
      for (let i = 0; i < 3; i++) V[i] = (car.current.p[i] - car.previous.p[i]) / h;
    } else {
      for (let i = 0; i < 3; i++) V[i] = car.V[i];
    }
    for (let i = 0; i < 3; i++) {
      const a = out.a[i];
      a[0] = R[i]; a[1] = R[3 + i]; a[2] = R[6 + i];
      out.c[i] = p[i] - V[i] * dt * 0.5;
    }
    for (let i = 0; i < 3; i++) out.e[i] = car.halfExtents[i] + Math.abs(dot3(V, out.a[i])) * dt * 0.5 + MARGIN;
    return out;
  }

  /** Plays a sound where something is, if it can be heard there (as breakables.js). */
  sound(event, where) {
    const sounds = this.race.sounds;
    const info = sounds?.sounds?.[event];
    if (!info) return null;
    const l = sounds.listener?.p;
    const p = typeof where === 'function' ? where() : where;
    if (l && p && info.is3D && !info.loop && Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]) > info.maxDistance) return null;
    return sounds.play(event, where);
  }

  /** The race's camera shake for the player (PropDB Camera Shake). */
  shake(racer, shake) {
    if (racer !== this.race.player || !shake || !(shake.magnitude > 0)) return;
    this.race.chase?.shake({ magnitude: shake.magnitude, frequency: shake.frequency, falloff: shake.falloff,
      priority: 0, time: shake.falloff + shake.duration }, true);
  }

  /** A clip of a prop's file, a looping one padded to the game's loop period (as track.js does). */
  clip(file, clips, name, loop, period) {
    const key = `${file}|${name}|${loop}`;
    if (!this.clips.has(key)) {
      const base = clips.find((c) => c.name === name) ?? null;
      let clip = base;
      if (base && loop && period > base.duration + 1e-4) {
        clip = base.clone();
        clip.tracks = clip.tracks.map((track) => {
          const n = track.times.length;
          if (n < 2) return track;
          const size = track.getValueSize();
          const times = new Float32Array(n + 1);
          times.set(track.times);
          times[n] = period;
          const values = new track.values.constructor(track.values.length + size);
          values.set(track.values);
          values.set(track.values.subarray(0, size), n * size);
          return new track.constructor(track.name, times, values);
        });
        clip.duration = period;
      }
      this.clips.set(key, clip);
    }
    return this.clips.get(key);
  }

  /** A node by its script path (and which of the same name, for the tests). */
  node(name, which = 0) {
    return this.nodes.filter((n) => n.data.n === name)[which] ?? null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const { car, hook, before } of this.carHooks ?? []) if (car.onStep === hook) car.onStep = before ?? null;
    if (this.stepHook) this.world.stepHooks.delete(this.stepHook);
    if (this.raycastHook && this.world.raycast === this.raycastHook) {
      if (this.raycastOwned) this.world.raycast = this.ownRaycast;
      else delete this.world.raycast;
    }
    for (const node of this.nodes) node.dispose?.();
    for (const s of this.solids) {
      if (s.parked) this.world.park(s.body, false);
      this.world.removeBody(s.body);
    }
    this.solids = [];
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.group);
    this.actions.clear();
    this.triggers = [];
    this.motions.clear();
    this.ticking.clear();
  }
}

// ---- the nodes ------------------------------------------------------------------------------------

function makeNode(dyn, data, index) {
  const Kind = KINDS[data.t] ?? Node;
  return new Kind(dyn, data, index);
}

class Node {
  constructor(dyn, data, index) {
    this.dyn = dyn;
    this.data = data;
    this.index = index;
    if (data.m) this.W = [...data.m];
    else if (data.p) this.W = compose(data.p, [0, 0, 0, 1]);
  }

  fire(plug, params = NO_PARAMS) {
    this.dyn.fire(this, plug, params);
  }

  input() {}

  /** Its place changed (a motion or an attachment moved it). */
  moved() {
    this.dirty = true;
  }

  get position() {
    return this.W ? [this.W[12], this.W[13], this.W[14]] : [0, 0, 0];
  }
}

class InitNode extends Node {}
class PreGameNode extends Node {}

/** VuDelayEntity: In (ignored while it waits) -> Out after Delay (+ a random share of Random Window). */
class DelayNode extends Node {
  input(plug, params) {
    if (plug !== 'In' || this.pending) return;
    this.pending = true;
    this.left = this.data.delay + Math.random() * this.data.window;
    this.params = params;
    this.dyn.ticking.add(this);
  }

  tick(dt) {
    this.left -= dt;
    if (this.left < 0) {
      this.pending = false;
      this.dyn.ticking.delete(this);
      this.fire('Out', this.params);
    }
  }
}

/** VuMultiDelayEntity: In -> outputs 1 to 8 as the time passes each one's delay. */
class MultiDelayNode extends Node {
  input(plug, params) {
    if (plug !== 'In' || this.running) return;
    this.running = true;
    this.t = -EPSILON;
    this.params = params;
    this.dyn.ticking.add(this);
  }

  tick(dt) {
    this.running = false;
    const t0 = this.t;
    const t1 = t0 + dt;
    this.data.delays.forEach((d, i) => {
      if (!(t0 < d)) return;
      if (t1 < d) this.running = true;
      else this.fire(String(i + 1), this.params);
    });
    this.t = t1;
    if (!this.running) this.dyn.ticking.delete(this);
  }
}

/** VuRandomTriggerEntity: Trigger -> one output picked by the weights (No Repeat: not the last). */
class RandomNode extends Node {
  input(plug, params) {
    if (plug !== 'Trigger') return;
    const w = [...this.data.weights];
    if (this.data.noRepeat && this.last >= 0) w[this.last] = 0;
    const total = w.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return;
    let r = Math.min(Math.random(), 0.9999999) * total;
    for (let i = 0; i < 8; i++) {
      if (r <= w[i]) {
        this.last = i;
        this.fire(String(i + 1), params);
        return;
      }
      r -= w[i];
    }
  }
}

/** VuSequencerEntity: each In fires the next output (1 to 8); Reset starts again. */
class SequencerNode extends Node {
  input(plug, params) {
    this.count ??= 0;
    if (plug === 'Reset') this.count = 0;
    else if (plug === 'In' && this.count < 8) {
      this.count++;
      this.fire(String(this.count), params);
    }
  }
}

/** VuCapacitorEntity: Out on the Capacity-th In. */
class CapacitorNode extends Node {
  input(plug, params) {
    this.count ??= 0;
    if (plug === 'Reset') this.count = 0;
    else if (plug === 'In' && ++this.count === this.data.capacity) this.fire('Out', params);
  }
}

/** VuOncePerLapFilterEntity: In from a car on a lap later than the last one's passes. */
class OncePerLapNode extends Node {
  input(plug, params) {
    if (plug !== 'In' || !params.racer) return;
    const race = this.dyn.race;
    const lap = Math.max(0, Math.floor((params.racer.state?.s ?? 0) / (race.track.line.length || 1)));
    if ((this.last ?? -1) < lap) {
      this.last = lap;
      this.fire('Out', params);
    }
  }
}

/** VuHumanFilterEntity: In from a human's car passes (Local: this browser's; Single Player: when
 * there is only one human). */
class HumanNode extends Node {
  input(plug, params) {
    const racer = params.racer;
    if (plug !== 'In' || !racer) return;
    const human = racer.player || (racer.remote && !racer.isAi);
    if (!human) return;
    if (this.data.local && (racer !== this.dyn.race.player || racer.remote)) return;
    if (this.data.single && this.dyn.race.racers.filter((r) => r.player || (r.remote && !r.isAi)).length !== 1) return;
    this.fire('Out', params);
  }
}

/** VuOneShotFilterEntity: the first In passes; Reset, SetShot. */
class OneShotNode extends Node {
  input(plug, params) {
    if (plug === 'Reset') this.shot = false;
    else if (plug === 'SetShot') this.shot = true;
    else if (plug === 'In' && !this.shot) {
      this.fire('Out', params);
      this.shot = true;
    }
  }
}

class ForwardNode extends Node {
  input(plug, params) {
    if (plug === 'Trigger') this.fire('OnTrigger', params);
  }
}

/** VuTriggerPlaneEntity / VuTriggerBoxEntity. */
class TriggerNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.box = data.t === 'box';
    this.bit = 1 << Math.max(0, TRIGGER_TYPES.indexOf(data.mask));
  }

  start() {
    if (this.data.active) this.dyn.setTrigger(this, true);
  }

  input(plug) {
    if (plug === 'Activate') this.dyn.setTrigger(this, true);
    else if (plug === 'Deactivate') this.dyn.setTrigger(this, false);
  }

  test(inst) {
    const M = this.W;
    const h = this.data.half;
    if (this.box) {
      const d0 = boxDistance(M, h, inst.prev) - inst.r0;
      const d1 = boxDistance(M, h, inst.cur) - inst.r1;
      if (d0 * d1 <= 0 && (d0 < 0) !== (d1 < 0)) this.#fire(d1 < 0 ? 'OnEnter' : 'OnExit', inst);
      return;
    }
    // the plane through its middle square to its Y axis, within its X and Z half extents
    const Y = [M[4], M[5], M[6]];
    const o = [M[12], M[13], M[14]];
    const d0 = dot3(Y, inst.prev) - dot3(Y, o);
    const d1 = dot3(Y, inst.cur) - dot3(Y, o);
    if (!(d0 * d1 <= 0 && (d0 > 0) !== (d1 > 0))) return;
    const seg = [inst.cur[0] - inst.prev[0], inst.cur[1] - inst.prev[1], inst.cur[2] - inst.prev[2]];
    const s = (dot3(Y, o) - dot3(Y, inst.prev)) / dot3(Y, seg);
    const q = [0, 1, 2].map((i) => inst.prev[i] + seg[i] * s - o[i]);
    const off = Math.max(Math.abs(q[0] * M[0] + q[1] * M[1] + q[2] * M[2]) - h[0],
      Math.abs(q[0] * M[8] + q[1] * M[9] + q[2] * M[10]) - h[2]);
    if (off < s * inst.r1 + inst.r0) this.#fire(d0 > 0 ? 'OnEnter' : 'OnExit', inst);
  }

  #fire(plug, inst) {
    this.dyn.stats.triggers++;
    this.fired = (this.fired ?? 0) + 1;
    this.fire(plug, { racer: inst.racer });
  }
}

/** The motions' common part (VuMotionEntity): Activate takes the target's motion (if free, and a
 * One Shot motion only once) and fires OnActivated; Deactivate frees it and fires OnDeactivated. */
class MotionNode extends Node {
  link() {
    this.target = this.dyn.nodes[this.data.target] ?? null;
  }

  start() {
    if (this.data.active) this.activate();
  }

  input(plug) {
    if (plug === 'Activate') this.activate();
    else if (plug === 'Deactivate') this.deactivate();
  }

  activate() {
    const target = this.target;
    if (!target || !target.W || this.used || target.motion) return;
    target.motion = this;
    this.active = true;
    if (this.data.oneShot) this.used = true;
    this.begin();
    this.dyn.motions.add(this);
    this.fire('OnActivated');
  }

  deactivate() {
    if (!this.active) return;
    this.active = false;
    this.dyn.motions.delete(this);
    this.fire('OnDeactivated');
    if (this.target.motion === this) this.target.motion = null;
  }
}

/** VuKeyframeMotionEntity (tick 0x1401f98e0). */
class KeyframeNode extends MotionNode {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.curve = new KeyframeCurve(data);
    this.pose = { p: [0, 0, 0], q: [0, 0, 0, 1] };
    this.t = 0;
  }

  link() {
    super.link();
    // a crate the path moves (VillageB's fountain): the race's own crate there
    if (this.data.crate) {
      const c = this.data.crate;
      this.crate = this.dyn.race.crates?.crates.find((k) => Math.hypot(k.position[0] - c[0], k.position[1] - c[1], k.position[2] - c[2]) < 0.5) ?? null;
      if (this.crate) this.crateOffset = this.crate.centre.map((v, i) => v - this.crate.position[i]);
    }
  }

  begin() {
    this.t = 0;
  }

  tick(dt) {
    const n = this.curve.keys.length;
    const T = this.curve.duration;
    if (n === 0) {
      this.deactivate();
      return;
    }
    if (n === 1 || T < EPSILON) {
      this.apply(this.curve.key(0, this.pose));
      this.deactivate();
      return;
    }
    let looped = false;
    if (T <= this.t) {
      if (this.data.loop) {
        const f = this.t / T;
        this.t = (f - Math.floor(f)) * T;
        looped = true;
      } else {
        this.apply(this.curve.key(n - 1, this.pose));
        this.deactivate();
        this.fire('OnDone');
        return;
      }
    }
    let t = this.t;
    const curve = this.data.curve ?? 0;
    if (this.data.ease && (curve === 0 || curve === 3)) {
      const s = t / T;
      t = (3 * s * s - 2 * s * s * s) * T;
    }
    this.apply(this.curve.pose(t, this.pose));
    this.t += dt;
    if (looped) this.fire('OnLoop');
  }

  /** The target where the path is (0x1401fa330): its position and turn, or what it had of either
   * the motion doesn't affect. */
  apply(pose) {
    const target = this.target;
    const W = target.W;
    const p = this.data.position ? pose.p : [W[12], W[13], W[14]];
    if (this.data.rotation) compose(p, pose.q, 1, W);
    else { W[12] = p[0]; W[13] = p[1]; W[14] = p[2]; }
    target.moved();
    if (this.crate) {
      const crate = this.crate;
      for (let i = 0; i < 3; i++) {
        crate.position[i] = W[12 + i];
        crate.centre[i] = W[12 + i] + this.crateOffset[i];
      }
      crate.fx?.setMatrix(W);
    }
  }
}

/** VuRotateMotionEntity (0x1401fadf0, 0x1401faf00): turning at Speed about Axis from where it was. */
class RotateNode extends MotionNode {
  begin() {
    this.base = [...this.target.W];
    const a = this.data.axis;
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    this.axis = [a[0] / l, a[1] / l, a[2] / l];
    this.angle = 0;
  }

  tick(dt) {
    let a = this.angle + this.data.speed * dt + Math.PI;
    a -= Math.floor(a / (2 * Math.PI)) * 2 * Math.PI;
    this.angle = a - Math.PI;
    const R = axisAngle(this.axis, this.angle, TMP_A);
    const W = this.target.W;
    if (this.data.local) multiply(this.base, R, W);
    else {                                   // (turned about the world's axis where it stands; no level uses it)
      const B = [...this.base];
      B[12] = B[13] = B[14] = 0;
      multiply(R, B, W);
      W[12] = this.base[12]; W[13] = this.base[13]; W[14] = this.base[14];
    }
    this.target.moved();
  }
}

/** VuAttachEntity: while attached, the child is at the parent's unscaled place x its bone's pose x
 * the relative offset; the child keeps its own scale. */
class AttachNode extends Node {
  link() {
    this.parent = this.dyn.nodes[this.data.parent] ?? null;
    this.child = this.dyn.nodes[this.data.child] ?? null;
    this.rel = this.data.rel ?? IDENTITY16;
  }

  depth() {
    let d = 0;
    let node = this.parent;
    const attaches = this.dyn.nodes.filter((n) => n instanceof AttachNode);
    while (node && d < 8) {
      const up = attaches.find((a) => a.child === node);
      node = up?.parent ?? null;
      d++;
    }
    return d;
  }

  start() {
    if (this.data.atStart) this.attached = true;
  }

  input(plug) {
    if (plug === 'Attach') this.attached = true;
    else if (plug === 'Detach') this.attached = false;
  }

  update() {
    if (!this.attached || !this.parent?.W || !this.child?.W) return;
    const bone = this.parent.bonePose?.(this.data.bone) ?? IDENTITY16;
    multiply(multiply(this.parent.W, bone, TMP_M), this.rel, this.child.W);
    this.child.moved();
  }
}

/** VuPlayAnimationEntity: Trigger sends its clip to the props wired to it (One Shot: once). */
class PlayNode extends Node {
  input(plug, params) {
    if (plug !== 'Trigger') return;
    if (this.data.oneShot && this.done) return;
    this.done = true;
    this.fire('PlayAnimation', { ...params, anim: this.data });
  }
}

/** VuStaticPfxEntity: Start (again from the start), Stop (no new particles), Kill (all gone). */
class PfxNode extends Node {
  start() {
    if (this.data.active) this.play();
  }

  input(plug) {
    if (plug === 'Start') this.play();
    else if (plug === 'Stop') this.handle?.stop(true);
    else if (plug === 'Kill') {
      this.handle?.stop(false);
      this.handle = null;
    }
  }

  play() {
    const pfx = this.dyn.race.pfx;
    if (!pfx || !this.data.effect) return;
    if (this.handle && !this.handle.finished) this.handle.stop(true);
    const options = { scale: this.data.scale ?? 1 };
    if (this.data.color) options.color = this.data.color;
    this.handle = pfx.start(this.data.effect, { follow: () => this.W }, options);
    this.started = (this.started ?? 0) + 1;
  }

  dispose() {
    this.handle?.stop(false);
    this.handle = null;
  }
}

/** VuAudioEmitterEntity: Start plays its event where it is (following it), Stop stops it. */
class AudioNode extends Node {
  start() {
    if (this.data.active) this.input('Start');
  }

  input(plug) {
    if (plug === 'Start') {
      this.handle?.stop();
      this.handle = this.dyn.sound(this.data.event, () => this.position);
      this.started = (this.started ?? 0) + 1;
    } else if (plug === 'Stop') {
      this.handle?.stop();
      this.handle = null;
    }
  }

  dispose() {
    this.handle?.stop();
    this.handle = null;
  }
}

/** VuExplosionEntity: Trigger -> the race's explosion of its ExplosionDB type where it is. */
class ExplosionNode extends Node {
  input(plug) {
    if (plug !== 'Trigger') return;
    this.dyn.stats.explosions++;
    this.count = (this.count ?? 0) + 1;
    this.dyn.race.explode?.(this.data.type, this.position, null);
  }
}

/** VuRectangularDirectionalForceAffectorEntity. */
class ForceNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.active = !!data.active;
    this.out = [0, 0, 0];
  }

  input(plug) {
    if (plug === 'Activate') this.active = true;
    else if (plug === 'Deactivate') this.active = false;
  }

  /** The push on a body (its centre P, velocity V, weight: its gravity x its mass): the force, or
   * null outside the box or at Max Speed along its Y. */
  push(P, V, weight) {
    const M = this.W;
    const h = this.data.half;
    const dx = P[0] - M[12]; const dy = P[1] - M[13]; const dz = P[2] - M[14];
    if (Math.abs(dx * M[0] + dy * M[1] + dz * M[2]) > h[0]) return null;
    if (Math.abs(dx * M[4] + dy * M[5] + dz * M[6]) > h[1]) return null;
    if (Math.abs(dx * M[8] + dy * M[9] + dz * M[10]) > h[2]) return null;
    if (!(V[0] * M[4] + V[1] * M[5] + V[2] * M[6] < this.data.maxSpeed)) return null;
    const k = this.data.accel * weight;
    this.out[0] = M[4] * k; this.out[1] = M[5] * k; this.out[2] = M[6] * k;
    return this.out;
  }
}

/** VuSpringEntity (contact 0x1400b3140, Decision tick 0x1400b32e0). */
class SpringNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.enabled = !!data.active;
    this.state = 1;
    this.timer = 0;
    this.shape = worldShape(data.shape, this.W);
  }

  input(plug) {
    if (plug === 'Enable') this.enabled = true;
    else if (plug === 'Disable') this.enabled = false;
  }

  touchTest(dt) {
    if (this.state === 2) {                  // off the world until Reset Time has gone
      this.timer += dt;
      if (this.timer >= this.data.reset) this.state = 1;
      return;
    }
    if (!this.enabled || !this.shape) return;
    for (const racer of this.dyn.race.racers) {
      if (racer.gone || !racer.physics) continue;
      const box = this.dyn.carBox(racer, dt, TMP_BOX);
      if (!touchesShape(box, this.shape)) continue;
      this.sprung(racer);
      return;
    }
  }

  sprung(racer) {
    const Z = [this.W[8], this.W[9], this.W[10]];
    const speed = this.data.speed;
    if (!racer.remote) {
      racer.physics.kick((V) => {
        const along = dot3(V, Z);
        for (let i = 0; i < 3; i++) V[i] += Z[i] * (speed - along);
      });
    }
    this.state = 2;
    this.timer = 0;
    this.count = (this.count ?? 0) + 1;
    this.dyn.stats.springs++;
    if (this.data.sfx) this.dyn.sound(this.data.sfx, this.position);
    this.fire('OnSprung', { racer });
  }
}

/** VuCarEffectEntity (contact 0x1400a4920, Decision tick 0x1400a4990): a car touching it gets the
 * Car Effect, and again once Repeat Delay has gone while it still touches (the cars this browser
 * drives: CarEffects.apply). */
class CarEffectNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.enabled = !!data.enabled;
    this.waits = new Map();                  // racer -> seconds before it can have it again
    this.shape = worldShape(data.shape, this.W);
  }

  input(plug) {
    if (plug === 'Enable') this.enabled = true;
    else if (plug === 'Disable') this.enabled = false;
  }

  touchTest(dt) {
    if (this.enabled && this.shape) {
      for (const racer of this.dyn.race.racers) {
        if (racer.gone || racer.remote || !racer.physics || this.waits.has(racer)) continue;
        const box = this.dyn.carBox(racer, dt, TMP_BOX);
        if (!touchesShape(box, this.shape)) continue;
        racer.effects?.apply(this.data.effect, null);
        this.waits.set(racer, this.data.repeat);
        this.count = (this.count ?? 0) + 1;
        this.dyn.stats.burns++;
      }
    }
    for (const [racer, t] of this.waits) {
      const left = t - dt;
      if (left <= 0) this.waits.delete(racer);
      else this.waits.set(racer, left);
    }
  }
}

/** A VuBreakableGamePropEntity the scripts move (the bats and seagulls, on their flight): a car
 * touching it breaks it as race/breakables.js breaks the scenery's (0x1400a3460, 0x1400a37b0), less
 * the broken model's pieces (its Pfx and Sfx play); OnBreak fires. */
class BreakableNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.hidden = !!data.hidden;
    this.shape = null;
    this.moved();
  }

  input(plug, params) {
    if (plug === 'Show') this.hidden = false;
    else if (plug === 'Hide') this.hidden = true;
    else if (plug === 'Break') this.smash(params.racer ?? null, ZERO3);
  }

  place() {
    this.dirty = false;
    this.shape = worldShape(this.data.shape, this.W, this.shape);
  }

  touchTest(dt) {
    if (this.hidden || this.broken || !this.shape) return;
    for (const racer of this.dyn.race.racers) {
      if (racer.gone || !racer.physics) continue;
      const box = this.dyn.carBox(racer, dt, TMP_BOX);
      if (!touchesShape(box, this.shape)) continue;
      this.toucher ??= { node: this, soft: !(this.data.thresholdSpeed > FLT_EPSILON) };
      touchCar(racer, this.toucher, normalTo(box.c, this.shape), box.V);
      const smash = (racer.effects?.counts?.smash ?? 0) > 0;
      const n = this.data.thresholdNormal ? normalTo(box.c, this.shape) : null;
      const speed = n ? Math.abs(dot3(box.V, n)) : Math.hypot(box.V[0], box.V[1], box.V[2]);
      if (speed > (this.data.thresholdSpeed ?? 0) || smash) {
        this.smash(racer, [...box.V]);
        return;
      }
    }
  }

  smash(racer, V) {
    if (this.broken) return;
    this.broken = true;
    this.hidden = true;
    this.dyn.stats.breaks++;
    const race = this.dyn.race;
    if (racer) {
      const smash = (racer.effects?.counts?.smash ?? 0) > 0;
      if (!racer.remote && this.data.speedPenalty > 0 && !smash) {
        const car = racer.physics;
        const durability = car.spec?.stats?.durability ?? 1;
        const toughness = racer.player ? 1 : (race.rules?.ai?.personality?.Performance?.Toughness ?? 1);
        const keep = 1 - this.data.speedPenalty / (toughness * durability);
        car.kick((v) => { for (let i = 0; i < 3; i++) v[i] *= keep; });
      }
      if (!smash) this.dyn.shake(racer, this.data.cameraShake);
    }
    if (this.data.pfx) race.pfx?.start(this.data.pfx, { matrix: [...this.W] }, { velocity: [...V] });
    if (this.data.sfx) this.dyn.sound(this.data.sfx, this.position);
    this.fire('OnBreak', { racer });
  }
}

/** A breakable prop of the scenery (race/breakables.js breaks it) whose OnBreak the scripts use
 * (SwampB's gold statue opens the temple's door): watched. */
class BreakWatchNode extends Node {
  link() {
    const p = this.data.p;
    this.item = this.dyn.race.breakables?.items?.find((i) => Math.hypot(i.p[0] - p[0], i.p[1] - p[1], i.p[2] - p[2]) < 0.5) ?? null;
  }

  touchTest() {
    if (this.item?.broken && !this.done) {
      this.done = true;
      this.fire('OnBreak', NO_PARAMS);
    }
  }
}

/** A prop the scripts move, show, hide or animate: an animated prop (its own rig and clips) or a
 * static one (its models); a moved static prop's collision moves with it; a ragdoll NPC stands solid
 * until a car hits it hard enough (0x1400a1130), then is gone (0x1400a05c0: the ragdoll itself isn't
 * made here) with its camera shake, Sfx and OnBreak. */
class PropNode extends Node {
  constructor(dyn, data, index) {
    super(dyn, data, index);
    this.S = data.s ?? ONE;
    this.hidden = !!data.hidden;
    this.object = new THREE.Group();
    this.object.name = data.n;
    this.object.matrixAutoUpdate = false;
    this.object.visible = !this.hidden;
    const gltf = data.file ? dyn.files.get(data.file) : null;
    if (gltf) {
      this.rig = SkeletonUtils.clone(gltf.scene);
      this.rig.traverse((node) => { if (node.isSkinnedMesh) node.frustumCulled = false; });
      this.object.add(this.rig);
      this.animations = gltf.animations;
      const skinned = this.rig.getObjectByProperty('isSkinnedMesh', true);
      this.bones = skinned?.skeleton.bones ?? [];
      this.animated = true;
    }
    for (const part of data.parts ?? []) {
      const model = dyn.files.get(part.file);
      if (!model) continue;
      const holder = new THREE.Group();
      holder.matrixAutoUpdate = false;
      holder.matrix.fromArray(toScene(part.m, TMP_S));
      holder.add(part.animated ? SkeletonUtils.clone(model.scene) : model.scene.clone());
      this.object.add(holder);
    }
    dyn.group.add(this.object);
    if (data.bodies?.length) this.body = dyn.solid(this, data.bodies);
    const hit = data.breakable;
    if (hit?.shape) {
      this.hit = hit;
      this.hitShape = null;
      // a ragdoll NPC with a threshold holds slower cars back: a solid (0x1400a1130: no contact
      // response only once hit)
      if (hit.thresholdSpeed > 0 && hit.shape.v) {
        this.body = dyn.solid(this, [hit.shape], { contact: (other, normal, closing) => this.#contact(other, normal, closing) });
      }
      this.touchTest = (dt) => this.#touchTest(dt);
    }
    if (this.body && this.hidden) dyn.parkSolid(this.body, true);
    this.moved();
  }

  input(plug, params) {
    if (plug === 'Show') this.setHidden(false);
    else if (plug === 'Hide') this.setHidden(true);
    else if (plug === 'PlayAnimation' && params.anim) this.play(params.anim, params);
  }

  setHidden(hidden) {
    if (this.broken) hidden = true;
    this.hidden = hidden;
    this.object.visible = !hidden;
    if (this.body) this.dyn.parkSolid(this.body, hidden);
  }

  /** PlayAnimation (0x14022a760): the clip from Start Time at Time Factor, looping or not; Blend
   * Time 0 replaces what played, more fades it in over that time. OnAnimStart fires. */
  play(anim, params) {
    this.animParams = params;
    const period = this.data.clips?.[anim.clip] ?? 0;
    const clip = this.rig ? this.dyn.clip(this.data.file, this.animations, anim.clip, anim.loop, period) : null;
    if (clip) {
      const mixer = this.dyn.mixer;
      const action = mixer.clipAction(clip, this.rig);
      const before = this.action;
      action.reset();
      action.setLoop(anim.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = anim.timeFactor ?? 1;
      action.time = anim.loop ? (anim.start ?? 0) % clip.duration : Math.min(anim.start ?? 0, clip.duration);
      action.play();
      if (before && before !== action) {
        if (anim.blend > 0) action.crossFadeFrom(before, anim.blend, false);
        else before.stop();
      }
      this.action = action;
      this.dyn.actions.set(action, this);
      this.clipName = anim.clip;
      this.plays = (this.plays ?? 0) + 1;
      this.dyn.stats.props++;
    }
    this.fire('OnAnimStart', params);
  }

  /** A bone's pose in the prop's own (unscaled) frame, game axes: by name, else its first bone. */
  bonePose(name) {
    if (!this.bones?.length) return IDENTITY16;
    let bone = name ? this.bones.find((b) => b.name === name) : null;
    bone ??= this.bones[0];
    if (this.poseFrame !== this.dyn.frame) {
      this.poseFrame = this.dyn.frame;
      this.place(false);
      this.object.updateMatrixWorld(true);
      this.inverse = (this.inverse ?? new THREE.Matrix4()).copy(this.object.matrixWorld).invert();
    }
    TMP_M4.multiplyMatrices(this.inverse, bone.matrixWorld);
    return fromScene(TMP_M4.elements, TMP_B);
  }

  /** Drawn (and its solid put) where it now is. */
  place(jump) {
    if (!this.dirty && !jump) return;
    this.dirty = false;
    const W = this.W;
    const S = this.animated ? this.S : ONE;
    for (let c = 0; c < 3; c++) {
      for (let r = 0; r < 3; r++) TMP_W[c * 4 + r] = W[c * 4 + r] * S[c];
      TMP_W[c * 4 + 3] = 0;
    }
    TMP_W[12] = W[12]; TMP_W[13] = W[13]; TMP_W[14] = W[14]; TMP_W[15] = 1;
    this.object.matrix.fromArray(toScene(TMP_W, TMP_S));
    this.object.matrixWorldNeedsUpdate = true;
    if (this.body && !this.body.parked) this.dyn.placeSolid(this.body, jump);
    if (this.hit) this.hitShape = worldShape(this.hit.shape, W, this.hitShape);
  }

  #touchTest(dt) {
    if (this.hidden || this.broken || !this.hitShape) return;
    for (const racer of this.dyn.race.racers) {
      if (racer.gone || !racer.physics) continue;
      const box = this.dyn.carBox(racer, dt, TMP_BOX);
      if (!touchesShape(box, this.hitShape)) continue;
      const smash = (racer.effects?.counts?.smash ?? 0) > 0;
      const n = normalTo(box.c, this.hitShape);
      this.toucher ??= { node: this, soft: false };
      touchCar(racer, this.toucher, n, box.V);
      const speed = Math.abs(dot3(box.V, n));
      if (speed > this.hit.thresholdSpeed || smash) {
        this.smashed(racer, [...box.V]);
        return;
      }
    }
  }

  /** A contact the physics made with its solid (0x1400a1130): past its threshold along the contact's
   * normal (or smashing) it breaks, the car going on as it went. */
  #contact(other, normal, closing) {
    if (this.broken || this.hidden || !other?.racer || other.remote) return;
    const racer = other.racer;
    const smash = (racer.effects?.counts?.smash ?? 0) > 0;
    if (!(Math.abs(closing) > this.hit.thresholdSpeed || smash)) return;
    this.dyn.asksBreak(this, racer, [...other.V], [...other.W]);
  }

  /** Hit (the tick 0x1400a05c0): gone, the car's camera shaken, its Sfx and Pfx, OnBreak. */
  smashed(racer, V) {
    if (this.broken) return;
    this.setHidden(true);
    this.broken = true;
    this.dyn.stats.breaks++;
    const smash = (racer?.effects?.counts?.smash ?? 0) > 0;
    if (racer && !smash) this.dyn.shake(racer, this.hit.cameraShake);
    if (this.hit.pfx) this.dyn.race.pfx?.start(this.hit.pfx, { matrix: [...this.W] }, { velocity: [...V] });
    if (this.hit.sfx) this.dyn.sound(this.hit.sfx, this.position);
    this.fire('OnBreak', { racer });
  }

  dispose() {
    this.action = null;
  }
}

const KINDS = {
  init: InitNode, preGame: PreGameNode, delay: DelayNode, multiDelay: MultiDelayNode, random: RandomNode,
  sequencer: SequencerNode, capacitor: CapacitorNode, oncePerLap: OncePerLapNode, human: HumanNode,
  oneShot: OneShotNode, forward: ForwardNode, plane: TriggerNode, box: TriggerNode, keyframe: KeyframeNode,
  rotate: RotateNode, attach: AttachNode, play: PlayNode, pfx: PfxNode, audio: AudioNode,
  explosion: ExplosionNode, force: ForceNode, spring: SpringNode, carEffect: CarEffectNode,
  breakable: BreakableNode, breakWatch: BreakWatchNode, prop: PropNode,
};

// ---- shapes -----------------------------------------------------------------------------------------

/** A node's shape (tools/web_dynamics.py: in its own unscaled frame) where the node is: a sphere
 * { c, r }, a box { c, a, e } (a box shape's corners) or triangles { v, i, bc, br }. */
function worldShape(shape, W, out = null) {
  if (!shape) return null;
  const at = (x, y, z, o) => {
    o[0] = W[0] * x + W[4] * y + W[8] * z + W[12];
    o[1] = W[1] * x + W[5] * y + W[9] * z + W[13];
    o[2] = W[2] * x + W[6] * y + W[10] * z + W[14];
    return o;
  };
  if (shape.radius !== undefined && !shape.v) {
    out ??= { kind: 'sphere', c: [0, 0, 0], r: shape.radius };
    at(...(shape.centre ?? [0, 0, 0]), out.c);
    return out;
  }
  if (!shape.v?.length) return null;
  if (shape.type === 'box') {
    if (!out) {
      const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < shape.v.length; k += 3) {
        for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], shape.v[k + c]); hi[c] = Math.max(hi[c], shape.v[k + c]); }
      }
      out = { kind: 'box', local: [0, 1, 2].map((c) => (lo[c] + hi[c]) / 2), c: [0, 0, 0], a: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
        e: [0, 1, 2].map((c) => (hi[c] - lo[c]) / 2) };
    }
    at(...out.local, out.c);
    for (let i = 0; i < 3; i++) { out.a[i][0] = W[i * 4]; out.a[i][1] = W[i * 4 + 1]; out.a[i][2] = W[i * 4 + 2]; }
    return out;
  }
  const n = shape.v.length / 3;
  out ??= { kind: 'mesh', v: new Float32Array(n * 3), i: shape.i, bc: [0, 0, 0], br: 0 };
  const p = [0, 0, 0];
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) {
    at(shape.v[k * 3], shape.v[k * 3 + 1], shape.v[k * 3 + 2], p);
    for (let c = 0; c < 3; c++) {
      out.v[k * 3 + c] = p[c];
      lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]);
    }
  }
  for (let c = 0; c < 3; c++) out.bc[c] = (lo[c] + hi[c]) / 2;
  out.br = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
  return out;
}

/** Whether a (car's) box reaches into a shape. */
function touchesShape(box, shape) {
  if (shape.kind === 'sphere') return boxSphere(box, shape.c, shape.r);
  if (shape.kind === 'box') return boxBox(box, shape);
  const reach = Math.hypot(box.e[0], box.e[1], box.e[2]) + shape.br;
  const dx = box.c[0] - shape.bc[0]; const dy = box.c[1] - shape.bc[1]; const dz = box.c[2] - shape.bc[2];
  if (dx * dx + dy * dy + dz * dz > reach * reach) return false;
  const V = shape.v; const I = shape.i;
  for (let t = 0; t < I.length; t += 3) {
    if (boxTriangle(box, V, I[t] * 3, I[t + 1] * 3, I[t + 2] * 3)) return true;
  }
  return false;
}

/** The direction from a shape's middle to a point (a contact's normal, near enough). */
/** A car touched a prop here (no physics contact): the touch its contact callback (0x140027100)
 * would see, for the nitro's crash and the ice's shatter (`soft`: a prop without a threshold, body
 * ext 0x1000, doesn't shatter it). This browser's cars only. */
function touchCar(racer, owner, n, V) {
  if (racer.remote) return;
  racer.physics.contact(owner, [n[0], n[1], n[2]], -dot3(V, n));
}

function normalTo(p, shape) {
  const c = shape.kind === 'mesh' ? shape.bc : shape.c;
  const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / l, d[1] / l, d[2] / l];
}

function boxSphere(box, c, r) {
  let d2 = 0;
  const d = [c[0] - box.c[0], c[1] - box.c[1], c[2] - box.c[2]];
  for (let i = 0; i < 3; i++) {
    const over = Math.abs(dot3(d, box.a[i])) - box.e[i];
    if (over > 0) d2 += over * over;
  }
  return d2 <= r * r;
}

/** Two boxes overlap (the separating axis test: 15 axes; Ericson's RTCD 4.4.1). */
function boxBox(A, B) {
  const R = TMP_R3; const AR = TMP_AR3;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      R[i][j] = dot3(A.a[i], B.a[j]);
      AR[i][j] = Math.abs(R[i][j]) + 1e-6;
    }
  }
  const d = [B.c[0] - A.c[0], B.c[1] - A.c[1], B.c[2] - A.c[2]];
  const t = [dot3(d, A.a[0]), dot3(d, A.a[1]), dot3(d, A.a[2])];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(t[i]) > A.e[i] + B.e[0] * AR[i][0] + B.e[1] * AR[i][1] + B.e[2] * AR[i][2]) return false;
  }
  for (let j = 0; j < 3; j++) {
    const ra = A.e[0] * AR[0][j] + A.e[1] * AR[1][j] + A.e[2] * AR[2][j];
    if (Math.abs(t[0] * R[0][j] + t[1] * R[1][j] + t[2] * R[2][j]) > ra + B.e[j]) return false;
  }
  for (let i = 0; i < 3; i++) {
    const i1 = (i + 1) % 3; const i2 = (i + 2) % 3;
    for (let j = 0; j < 3; j++) {
      const j1 = (j + 1) % 3; const j2 = (j + 2) % 3;
      const ra = A.e[i1] * AR[i2][j] + A.e[i2] * AR[i1][j];
      const rb = B.e[j1] * AR[i][j2] + B.e[j2] * AR[i][j1];
      if (Math.abs(t[i2] * R[i1][j] - t[i1] * R[i2][j]) > ra + rb) return false;
    }
  }
  return true;
}

/** A box and a triangle (corners at V[a], V[b], V[c]) overlap (Akenine-Moller's 13 axes). */
function boxTriangle(box, V, a, b, c) {
  const v = TMP_TRI;
  for (const [k, o] of [[0, a], [1, b], [2, c]]) {
    const d = [V[o] - box.c[0], V[o + 1] - box.c[1], V[o + 2] - box.c[2]];
    v[k][0] = dot3(d, box.a[0]); v[k][1] = dot3(d, box.a[1]); v[k][2] = dot3(d, box.a[2]);
  }
  const e = box.e;
  for (let i = 0; i < 3; i++) {                                     // the box's faces
    if (Math.min(v[0][i], v[1][i], v[2][i]) > e[i] || Math.max(v[0][i], v[1][i], v[2][i]) < -e[i]) return false;
  }
  const f = [sub3(v[1], v[0]), sub3(v[2], v[1]), sub3(v[0], v[2])];
  const n = cross3(f[0], f[1]);                                     // the triangle's plane
  const pr = e[0] * Math.abs(n[0]) + e[1] * Math.abs(n[1]) + e[2] * Math.abs(n[2]);
  if (Math.abs(dot3(n, v[0])) > pr) return false;
  for (let i = 0; i < 3; i++) {                                     // the edges' crosses
    for (let j = 0; j < 3; j++) {
      const axis = [0, 0, 0];
      axis[(i + 1) % 3] = -f[j][(i + 2) % 3];
      axis[(i + 2) % 3] = f[j][(i + 1) % 3];
      const p0 = dot3(axis, v[0]); const p1 = dot3(axis, v[1]); const p2 = dot3(axis, v[2]);
      const r = e[0] * Math.abs(axis[0]) + e[1] * Math.abs(axis[1]) + e[2] * Math.abs(axis[2]);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return false;
    }
  }
  return true;
}

/** The signed distance of a point outside a box (its largest overshoot on an axis; 0x1401fba00). */
function boxDistance(M, h, p) {
  const dx = p[0] - M[12]; const dy = p[1] - M[13]; const dz = p[2] - M[14];
  return Math.max(Math.abs(dx * M[0] + dy * M[1] + dz * M[2]) - h[0],
    Math.abs(dx * M[4] + dy * M[5] + dz * M[6]) - h[1],
    Math.abs(dx * M[8] + dy * M[9] + dz * M[10]) - h[2]);
}

function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

const ZERO3 = Object.freeze([0, 0, 0]);
const TMP_Q = [0, 0, 0, 1];
const TMP_R = new Array(9);
const TMP_A = new Array(16);
const TMP_M = new Array(16);
const TMP_B = new Array(16);
const TMP_S = new Array(16);
const TMP_W = new Array(16);
const TMP_M4 = new THREE.Matrix4();
const TMP_R3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
const TMP_AR3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
const TMP_TRI = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
const TMP_BOX = { c: [0, 0, 0], a: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], e: [0, 0, 0], V: [0, 0, 0] };
