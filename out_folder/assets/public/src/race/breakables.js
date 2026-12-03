// The props cars smash (palms, lamps, crates, chickens, huts...) and the ones they push about (the
// metal barrels), as the game runs them (exe; S\specs3\breakables.md). Game axes: X right, Y
// forward, Z up; the scene's are (-x, z, y). Made from tracks/<id>.json `breakables` and the models
// in tracks/breakables/ (9_web_assets.py, tools/web_breakables.py); the track's own scene leaves them out.
// - A breakable (VuBreakableGamePropEntity) stands still until a car touches it (contact callback
//   0x1400a3460): it breaks when their speed (along the contact's normal for a prop whose PropDB
//   type has Threshold Normal) is above its type's Threshold Speed (0 but for Large: 50 mph), or at
//   once for a smashing car (Toughness, Super). Only a prop with a threshold stops a slower car (a
//   solid body here); the others let every car through. The car that breaks one loses that share of
//   its speed: its velocity times 1 - Speed Penalty / (Toughness x Durability), nothing while it
//   smashes (every car this browser drives; online, other browsers' cars break props here from their
//   boxes and motion, their own browser slows them).
// - Breaking (the Decision tick 0x1400a37b0): the prop and its body go, its broken model's pieces
//   fly (VuBreakableModelInstance 0x1402b5850, 0x1402b6170), its Pfx starts with the breaker's
//   velocity, its Sfx plays there, the breaking car's camera shakes (the player's; not while
//   smashing), and whatever its OnBreak breaks breaks too (a chicken on a crate). Broken props stay
//   broken for the race.
// - The pieces: each part of the broken model from where it sat (the prop unscaled, as the game
//   places them), with a random velocity in the hit's frame (sideways, along the hit, up) plus the
//   hit's velocity, a random spin about the prop's axes added straight to its Euler angles, a random
//   damping, falling at the model's Gravity (9.806 unless set); opaque for Fade Delay, then fading
//   over Fade Time. They pass through everything.
// - An explosion breaks the props within its BreakableDist (0x1400a2e50), throwing the pieces away
//   from it at BreakableSpeed; a missile that hits one breaks it (0x1400a32a0) and ends there
//   (missileHit); the Death Bat's flight, the Earth Strike's sweep and the lightning's bolt break
//   what they pass through (smash).
// - A dynamic prop (VuDynamicGamePropEntity, 0x1400a5f10) is a rigid body (Mass 100 unless set),
//   asleep until touched; a car running into it (0x1400a90a0) at over its type's Threshold Speed,
//   at most once a second, plays its Sfx there and shakes that car's camera (0x1400a9290); a
//   smashing car sends it flying (twice the impulse). Explosions and missiles push it.
// - A car touching a prop here also counts as a touch for the car's own contact rules (0x140027100:
//   the props are bodies of the level's group, which report their contacts even when they let the
//   car through): a car with TNT (VuCarNitroEffect) touching one side-on crashes, and blows up; a
//   frozen car hitting one side-on faster than ShatterIceThreshold shatters, unless it is a prop
//   without a threshold (body ext 0x1000, 0x1400a27a0: all but Large ones).
// - The animals that go limp when hit (VuAnimatedBreakableRagdollEntity: VillageA's shark, SwampA's
//   gators) are items of kinds with `ragdoll`: they break by the same rules (along the contact's
//   normal, no speed penalty) and race/ragdoll-props.js draws them and makes them ragdolls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { REFLECTED } from '../water.js';
import { RagdollProps } from './ragdoll-props.js';

const MPH = 0.44704;
const DEG = Math.PI / 180;
const CELL = 16;                    // m: the grid the cars look up nearby props in
const MARGIN = 0.02;                // m: a car's box grown by this for touching
const MAX_PIECES = 500;             // live pieces at most (web budget: the oldest breaks' go first)
const DEBRIS_RANGE = 300;           // m from the camera past which no pieces are made (web budget)
const ISLAND_SLEEPING = 2;          // Bullet: a body asleep until something wakes it
const FELL = 100;                   // m below the track's lowest point: a dynamic prop is gone
const ZERO = [0, 0, 0];
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const FLT_EPSILON = 1.1920929e-7;

/** Loads the models of a track's breakables (tracks/<id>.json `breakables`): { info, files }. */
export async function loadBreakables(info) {
  if (!info?.items?.length) return { info: null, files: new Map() };
  const used = new Set(info.items.map((item) => info.kinds[item.kind]?.file).filter(Boolean));
  const loader = new GLTFLoader();
  const files = new Map();
  await Promise.all([...used].map((file) => loader.loadAsync(`assets/${file}`)
    .then((gltf) => files.set(file, gltf))
    .catch((error) => console.warn(`breakables: ${file}`, error))));
  return { info, files };
}

export class Breakables {
  /** race: the Race (its track, world, racers, pfx, sounds, chase camera); loaded: loadBreakables's. */
  constructor(race, loaded) {
    const t0 = performance.now();
    this.race = race;
    this.world = race.world;
    this.group = new THREE.Group();
    this.group.name = 'Breakables';
    race.track.scene.add(this.group);
    this.convert = race.track.material ?? ((m) => m);
    this.pieces = [];                 // live breaks' pieces: { parts, meshes, materials, time, fadeTime }
    this.pieceCount = 0;
    this.pending = [];                // breaks the physics' contacts asked for this step
    this.stats = { broken: 0, cars: 0, remote: 0, contacts: 0, explosions: 0, missiles: 0, chained: 0, hits: 0, pieces: 0, dropped: 0 };
    this.stamp = 0;
    this.grid = new Map();
    const info = loaded?.info;
    this.kinds = (info?.kinds ?? []).map((kind) => ({ ...kind, gltf: loaded.files.get(kind.file) ?? null }));
    this.items = (info?.items ?? []).map((item, index) => this.#item(item, index));
    this.dynamic = this.items.filter((item) => item.kind.dynamic);
    for (const item of this.items) if (!item.kind.dynamic) this.#insert(item);
    this.#draw();
    // the animals that go limp when hit (ragdoll-props.js)
    const npcs = this.items.filter((item) => item.kind.ragdoll);
    this.npcs = npcs.length ? new RagdollProps(this, npcs) : null;
    this.#bodies();
    for (const kind of this.kinds) if (kind.pieces) this.#pieceTemplate(kind);     // ready before the start: no hitch at a first break
    this.hook = () => this.#afterStep();
    this.world.stepHooks.add(this.hook);
    this.setupMs = performance.now() - t0;
  }

  // ---- setting up ----------------------------------------------------------------------------------

  #item(data, index) {
    const kind = this.kinds[data.kind];
    const q = data.q;
    const R = quatMatrix(q);
    const s = data.s;
    const p = data.p;
    const item = { index, name: data.name, kind, p, q, R, s, breaks: data.breaks ?? [], broken: false, stamp: 0, slot: 0 };
    item.shape = kind.shape ? worldShape(kind.shape, R, s, p) : null;
    return item;
  }

  /** Into every grid cell its shape's bounds reach. */
  #insert(item) {
    const b = item.shape;
    if (!b) return;
    const [x0, y0, x1, y1] = [b.bc[0] - b.br, b.bc[1] - b.br, b.bc[0] + b.br, b.bc[1] + b.br].map((v) => Math.floor(v / CELL));
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = cellKey(x, y);
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, list = []);
        list.push(item);
      }
    }
  }

  /** One instanced mesh per kind and part of its model, every prop of the kind an instance. */
  #draw() {
    const byKind = new Map();
    for (const item of this.items) {
      if (!byKind.has(item.kind)) byKind.set(item.kind, []);
      const list = byKind.get(item.kind);
      item.slot = list.length;
      list.push(item);
    }
    for (const [kind, items] of byKind) {
      kind.parts = [];
      const intact = kind.gltf?.scene.getObjectByName('Intact');
      if (!intact) continue;
      kind.gltf.scene.updateMatrixWorld(true);
      intact.traverse((node) => {
        if (!node.isMesh) return;
        const material = Array.isArray(node.material) ? node.material.map((m) => this.convert(m, false)) : this.convert(node.material, false);
        const mesh = new THREE.InstancedMesh(node.geometry, material, items.length);
        mesh.name = `${kind.name}:${node.name}`;
        if (kind.dynamic) {
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.frustumCulled = false;          // they move: no fixed bounds
        }
        if (kind.reflect) mesh.layers.enable(REFLECTED);
        kind.parts.push({ mesh, local: node.matrixWorld.clone() });
        this.group.add(mesh);
      });
      for (const item of items) this.#place(item, item.R, item.p);
      for (const part of kind.parts) {
        part.mesh.instanceMatrix.needsUpdate = true;
        if (!kind.dynamic) part.mesh.computeBoundingSphere();
      }
    }
  }

  /** An item's instances at rotation R and position p (game axes), its scale kept. */
  #place(item, R, p) {
    sceneMatrix(R, p, item.s, TMP_M);
    for (const part of item.kind.parts ?? []) {
      TMP_M2.multiplyMatrices(TMP_M, part.local);
      part.mesh.setMatrixAt(item.slot, TMP_M2);
    }
  }

  #hide(item) {
    for (const part of item.kind.parts ?? []) {
      part.mesh.setMatrixAt(item.slot, HIDDEN);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** The physics' bodies: a solid one for each breakable a slow car can't break (a threshold),
   * a rigid body for each dynamic prop. */
  #bodies() {
    const { Ammo } = this.world;
    this.transform = this.world.keep(new Ammo.btTransform());
    this.rotation = this.world.keep(new Ammo.btQuaternion(0, 0, 0, 1));
    for (const item of this.items) {
      if (!item.shape) continue;
      if (item.kind.dynamic) this.#dynamicBody(item);
      else if (item.kind.thresholdSpeed > 0) this.#solidBody(item);
    }
  }

  #btShape(shape, scaled) {
    const { Ammo } = this.world;
    const keep = (o) => this.world.keep(o);
    const v = (x, y, z) => this.world.vector(0, x, y, z);
    if (shape.type === 'box') return keep(new Ammo.btBoxShape(v(...scaled.half)));
    if (shape.type === 'sphere') return keep(new Ammo.btSphereShape(scaled.radius));
    if (shape.type === 'cylinder') {
      const r = scaled.radius; const h = scaled.halfHeight;
      if (shape.axis === 0) return keep(new Ammo.btCylinderShapeX(v(h, r, r)));
      if (shape.axis === 1) return keep(new Ammo.btCylinderShape(v(r, h, r)));
      return keep(new Ammo.btCylinderShapeZ(v(r, r, h)));
    }
    return null;
  }

  /** A breakable that stops cars below its threshold: a static body where it stands, of the same
   * group as the track (the game's static props, group 1: everything touches them). */
  #solidBody(item) {
    const { Ammo } = this.world;
    const shape = item.shape;
    let btShape;
    if (shape.type === 'mesh') {
      const mesh = this.world.keep(new Ammo.btTriangleMesh(true, false));
      const V = shape.vertices;
      const [a, b, c] = [1, 2, 3].map((slot) => this.world.v[slot]);
      for (let t = 0; t < shape.triangles.length; t += 3) {
        const i = shape.triangles[t] * 3; const j = shape.triangles[t + 1] * 3; const k = shape.triangles[t + 2] * 3;
        a.setValue(V[i], V[i + 1], V[i + 2]);
        b.setValue(V[j], V[j + 1], V[j + 2]);
        c.setValue(V[k], V[k + 1], V[k + 2]);
        mesh.addTriangle(a, b, c, false);
      }
      btShape = this.world.keep(new Ammo.btBvhTriangleMeshShape(mesh, true, true));
    } else {
      btShape = this.#btShape(item.kind.shape, shape);
    }
    if (!btShape) return;
    const body = this.world.addBody(0, btShape, this.world.vector(1, 0, 0, 0), 'track');
    if (shape.type !== 'mesh') this.#setTransform(body, shape.c, item.q);
    item.body = body;
    this.world.own(body, { breakable: item, contact: (other, normal, closing) => this.#contact(item, other, normal, closing) });
  }

  #setTransform(body, p, q) {
    const t = this.transform;
    t.setIdentity();
    t.setOrigin(this.world.vector(0, p[0], p[1], p[2]));
    this.rotation.setValue(q[0], q[1], q[2], q[3]);
    t.setRotation(this.rotation);
    body.setWorldTransform(t);
    body.getMotionState().setWorldTransform(t);
  }

  /** A dynamic prop's rigid body: its shape about its centre of mass, asleep (the game's rigid body
   * starts inactive), in the props' group. */
  #dynamicBody(item) {
    const { Ammo } = this.world;
    const spec = item.kind.body;
    const shape = item.shape;
    let btShape = this.#btShape(item.kind.shape, shape);
    if (!btShape) return;
    const com = mul3(spec.centerOfMass, item.s);
    item.com = com;
    const offset = sub3(mul3(item.kind.shape.offset, item.s), com);
    if (Math.hypot(...offset) > 1e-4) {             // the shape off the centre of mass
      const compound = this.world.keep(new Ammo.btCompoundShape());
      const t = this.transform;
      t.setIdentity();
      t.setOrigin(this.world.vector(0, ...offset));
      compound.addChildShape(t, btShape);
      btShape = compound;
    }
    const inertia = this.world.vector(1, 0, 0, 0);
    btShape.calculateLocalInertia(spec.mass, inertia);
    const body = this.world.addBody(spec.mass, btShape, inertia, 'prop');
    this.#setTransform(body, add3(item.p, rotate(item.R, com)), item.q);
    body.setSleepingThresholds(0.8, 1.0);           // VuRigidBodyComponent's defaults
    body.forceActivationState(ISLAND_SLEEPING);
    item.body = body;
    item.hitTimer = spec.hitInterval;
    item.V = [0, 0, 0];
    item.hitBy = null;
    item.bodyP = [...item.p];
    item.bodyR = [...item.R];
    this.world.own(body, { breakable: item, V: item.V, contact: (other, normal, closing) => this.#dynamicContact(item, other, normal, closing) });
  }

  // ---- each frame --------------------------------------------------------------------------------

  /** Once a frame before the physics steps (dt: the race's frame time): every car against the props
   * near it, the dynamic props drawn where their bodies are, the pieces flying. */
  update(dt) {
    if (!(dt > 0)) return;
    for (const racer of this.race.racers) {
      if (racer.gone || !racer.physics) continue;
      this.#touches(racer, dt);
    }
    for (const item of this.dynamic) this.#dynamicFrame(item, dt);
    this.#fly(dt);
    this.npcs?.update(dt);
  }

  /** A car's box swept over the frame against the props in its cells (0x1400a3460's rule). */
  #touches(racer, dt) {
    const car = racer.physics;
    const V = car.V;
    const box = TMP_BOX;
    const R = car.R;
    for (let i = 0; i < 3; i++) {
      const a = box.a[i];
      a[0] = R[i]; a[1] = R[3 + i]; a[2] = R[6 + i];
      box.c[i] = car.P[i] + V[i] * dt * 0.5;
    }
    for (let i = 0; i < 3; i++) box.e[i] = car.halfExtents[i] + Math.abs(dot3(V, box.a[i])) * dt * 0.5 + MARGIN;
    const reach = Math.hypot(box.e[0], box.e[1], box.e[2]);
    const stamp = ++this.stamp;
    const x0 = Math.floor((box.c[0] - reach) / CELL); const x1 = Math.floor((box.c[0] + reach) / CELL);
    const y0 = Math.floor((box.c[1] - reach) / CELL); const y1 = Math.floor((box.c[1] + reach) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const list = this.grid.get(cellKey(x, y));
        if (!list) continue;
        for (const item of list) {
          if (item.broken || item.stamp === stamp) continue;
          item.stamp = stamp;
          const s = item.shape;
          const dx = s.bc[0] - box.c[0]; const dy = s.bc[1] - box.c[1]; const dz = s.bc[2] - box.c[2];
          const r = reach + s.br;
          if (dx * dx + dy * dy + dz * dz > r * r) continue;
          const n = touch(box, s, V, TMP_N);
          if (!n) continue;
          touched(racer, item, n, V);
          const kind = item.kind;
          const smash = (racer.effects?.counts?.smash ?? 0) > 0;
          const speed = kind.thresholdNormal ? Math.abs(dot3(V, n)) : Math.hypot(V[0], V[1], V[2]);
          if (speed > kind.thresholdSpeed || smash) this.#break(item, { racer, velocity: [...V], cause: racer.remote ? 'remote' : 'cars' });
        }
      }
    }
  }

  /** A contact the physics made with a solid breakable (a car the frame's look missed, e.g. one
   * pushed into it within the frame): broken at once if fast enough, the car's motion from before
   * the step given back (less the penalty), as if it had never bounced. */
  #contact(item, other, normal, closing) {
    if (item.broken || !other?.racer || other.remote) return;
    const racer = other.racer;
    const smash = (racer.effects?.counts?.smash ?? 0) > 0;
    const speed = item.kind.thresholdNormal ? Math.abs(closing) : Math.hypot(...other.V);
    if (!(speed > item.kind.thresholdSpeed || smash)) return;
    if (!this.pending.some((p) => p.item === item)) this.pending.push({ item, racer, V: [...other.V], W: [...other.W] });
  }

  #afterStep() {
    if (!this.pending.length) return;
    const pending = this.pending;
    this.pending = [];
    for (const { item, racer, V, W } of pending) {
      if (item.broken) continue;
      racer.physics.kick((v, w) => { for (let i = 0; i < 3; i++) { v[i] = V[i]; w[i] = W[i]; } });
      this.#break(item, { racer, velocity: V, cause: 'contacts' });
    }
  }

  /** Breaks a prop (0x1400a3460's hit, then the Decision tick 0x1400a37b0). racer: the car that
   * broke it, or null (an explosion, a missile, another prop's OnBreak); velocity: the hit's. */
  #break(item, { racer = null, velocity = ZERO, cause }) {
    if (item.broken || item.kind.dynamic) return;
    item.broken = true;
    this.stats.broken++;
    this.stats[cause] = (this.stats[cause] ?? 0) + 1;
    const race = this.race;
    const kind = item.kind;
    this.#hide(item);
    if (item.body) {
      this.world.removeBody(item.body);
      item.body = null;
    }
    if (racer) {
      const smash = (racer.effects?.counts?.smash ?? 0) > 0;
      // the car's speed: this browser's cars only; a smashing car loses none
      if (!racer.remote && kind.speedPenalty > 0 && !smash) {
        const car = racer.physics;
        const durability = car.spec?.stats?.durability ?? 1;
        const toughness = racer.player ? 1 : (race.rules?.ai?.personality?.Performance?.Toughness ?? 1);
        const keep = 1 - kind.speedPenalty / (toughness * durability);
        car.kick((V) => { for (let i = 0; i < 3; i++) V[i] *= keep; });
      }
      // OnCameraShake to the car: the player's camera (a smashing car ignores it)
      const shake = kind.cameraShake;
      if (racer === race.player && shake && !smash && shake.magnitude > 0) {
        race.chase?.shake({ magnitude: shake.magnitude, frequency: shake.frequency, falloff: shake.falloff,
          priority: 0, time: shake.falloff + shake.duration }, true);
      }
    }
    const W = frame16(item.R, item.p);
    this.#pieces(item, velocity);
    if (kind.pfx) race.pfx?.start(kind.pfx, { matrix: W }, { velocity: [...velocity] });
    if (kind.sfx) this.#sound(kind.sfx, item.p);
    if (kind.ragdoll) this.npcs?.limp(item, velocity, racer);      // an animal goes limp
    // OnBreak -> Break: what stands on it breaks too (no hitter, no hit velocity)
    for (const index of item.breaks) {
      const other = this.items[index];
      if (other && !other.broken) this.#break(other, { cause: 'chained' });
    }
  }

  #sound(event, where) {
    const sounds = this.race.sounds;
    const info = sounds?.sounds?.[event];
    if (!info) return;
    const l = sounds.listener?.p;
    if (l && info.is3D && Math.hypot(where[0] - l[0], where[1] - l[1], where[2] - l[2]) > info.maxDistance) return;   // not heard
    sounds.play(event, [...where]);
  }

  // ---- the pieces ----------------------------------------------------------------------------------

  /** The broken model's pieces for a kind, once: each node of 'Broken' with its meshes (their
   * geometry in model space less the piece's middle) and that middle (game axes). */
  #pieceTemplate(kind) {
    if (kind.pieceTemplate !== undefined) return kind.pieceTemplate;
    kind.pieceTemplate = null;
    const broken = kind.gltf?.scene.getObjectByName('Broken');
    if (!broken) return null;
    kind.gltf.scene.updateMatrixWorld(true);
    const associations = kind.gltf.parser?.associations;
    const byNode = new Map();
    broken.traverse((node) => {
      if (!node.isMesh) return;
      let owner = node;
      while (owner.parent && owner !== broken && associations?.get(owner)?.nodes === undefined) owner = owner.parent;
      if (!byNode.has(owner)) byNode.set(owner, []);
      byNode.get(owner).push(node);
    });
    const pieces = [];
    for (const meshes of byNode.values()) {
      const box = new THREE.Box3();
      for (const m of meshes) {
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
      }
      const centre = box.getCenter(new THREE.Vector3());
      const parts = meshes.map((m) => {
        const geometry = m.geometry.clone().applyMatrix4(m.matrixWorld).translate(-centre.x, -centre.y, -centre.z);
        const material = Array.isArray(m.material) ? m.material.map((x) => this.convert(x, false)) : this.convert(m.material, false);
        return { geometry, material };
      });
      pieces.push({ parts, centre: [-centre.x, centre.z, centre.y] });   // model space, game axes
    }
    kind.pieceTemplate = pieces.length ? pieces : null;
    return kind.pieceTemplate;
  }

  /** The prop's pieces thrown about (0x1402b5850): from where each sat in the unscaled prop, a
   * velocity in the hit's frame plus the hit's, a spin about the prop's axes, a damping. */
  #pieces(item, hitVel) {
    const template = this.#pieceTemplate(item.kind);
    if (!template) return;
    const cam = this.race.camera?.position;
    if (cam && Math.hypot(-cam.x - item.p[0], cam.z - item.p[1], cam.y - item.p[2]) > DEBRIS_RANGE) return;
    while (this.pieces.length && this.pieceCount + template.length > MAX_PIECES) {
      this.#dropBreak(this.pieces[0]);
      this.stats.dropped++;
    }
    const k = item.kind.pieces;
    const B = basis(hitVel);
    const R = item.R;
    const X = [R[0], R[3], R[6]]; const Y = [R[1], R[4], R[7]]; const Z = [R[2], R[5], R[8]];
    const lerp = (a, b) => a + (b - a) * Math.random();
    const materials = new Map();
    const clone = (m) => {
      if (!materials.has(m)) {
        const c = m.clone();
        c.userData.alphaTest = m.alphaTest;
        materials.set(m, c);
      }
      return materials.get(m);
    };
    const pieces = template.map((piece) => {
      const pos = add3(item.p, rotate(R, piece.centre));
      const lx = lerp(k.minLin[0], k.maxLin[0]); const ly = lerp(k.minLin[1], k.maxLin[1]); const lz = lerp(k.minLin[2], k.maxLin[2]);
      const v = [0, 1, 2].map((i) => B[0][i] * lx + B[1][i] * ly + B[2][i] * lz + hitVel[i]);
      const ax = lerp(k.minAng[0], k.maxAng[0]) * DEG; const ay = lerp(k.minAng[1], k.maxAng[1]) * DEG; const az = lerp(k.minAng[2], k.maxAng[2]) * DEG;
      const w = [0, 1, 2].map((i) => X[i] * ax + Y[i] * ay + Z[i] * az);
      const meshes = piece.parts.map((part) => {
        const mesh = new THREE.Mesh(part.geometry, Array.isArray(part.material) ? part.material.map(clone) : clone(part.material));
        mesh.matrixAutoUpdate = false;
        mesh.userData.noShadow = true;           // the game's breakable pieces cast none (race/shadows.js)
        if (item.kind.reflect) mesh.layers.enable(REFLECTED);
        this.group.add(mesh);
        return mesh;
      });
      // the Euler angles the game keeps (x about X, y about Y, z about Z: R = Rz Ry Rx)
      const euler = [Math.atan2(R[7], R[8]), Math.asin(Math.max(-1, Math.min(1, -R[6]))), Math.atan2(R[3], R[0])];
      return { pos, v, w, euler, damping: lerp(k.minDamping, k.maxDamping), meshes };
    });
    const entry = { pieces, materials: [...materials.values()], time: k.fadeDelay + k.fadeTime, fadeTime: k.fadeTime,
      gravity: k.gravity, fading: false, count: pieces.length };
    this.pieces.push(entry);
    this.pieceCount += entry.count;
    this.stats.pieces += entry.count;
    this.#flyEntry(entry, 0);
  }

  #dropBreak(entry) {
    for (const piece of entry.pieces) for (const mesh of piece.meshes) mesh.removeFromParent();
    for (const m of entry.materials) m.dispose();
    this.pieceCount -= entry.count;
    const i = this.pieces.indexOf(entry);
    if (i >= 0) this.pieces.splice(i, 1);
  }

  /** The pieces' tick (0x1402b6170) and fade (0x1402c38c0: alpha = time left / Fade Time). */
  #fly(dt) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const entry = this.pieces[i];
      entry.time -= dt;
      if (entry.time < 0) {
        this.#dropBreak(entry);
        continue;
      }
      this.#flyEntry(entry, dt);
    }
  }

  #flyEntry(entry, dt) {
    const g = entry.gravity;
    for (const p of entry.pieces) {
      if (dt > 0) {
        p.pos[0] += p.v[0] * dt;
        p.pos[1] += p.v[1] * dt;
        p.pos[2] += p.v[2] * dt - 0.5 * g * dt * dt;
        const keep = 1 - Math.min(1, dt * p.damping);
        p.v[0] *= keep;
        p.v[1] *= keep;
        p.v[2] = (p.v[2] - g * dt) * keep;
        p.euler[0] += p.w[0] * dt;
        p.euler[1] += p.w[1] * dt;
        p.euler[2] += p.w[2] * dt;
      }
      eulerMatrix(p.euler, TMP_R);
      sceneMatrix(TMP_R, p.pos, ONE, TMP_M);
      for (const mesh of p.meshes) {
        mesh.matrix.copy(TMP_M);
        mesh.matrixWorldNeedsUpdate = true;
      }
    }
    const alpha = entry.fadeTime > 0 ? Math.min(1, Math.max(0, entry.time / entry.fadeTime)) : 1;
    if (alpha < 1) {
      for (const m of entry.materials) {
        if (!entry.fading) {
          m.transparent = true;
          m.needsUpdate = true;
        }
        m.opacity = alpha;
        if (m.userData.alphaTest > 0) m.alphaTest = m.userData.alphaTest * alpha;
      }
      entry.fading = true;
    }
  }

  // ---- the dynamic props ------------------------------------------------------------------------------

  /** A car ran into a dynamic prop (0x1400a90a0): a hit, once a second at most, over its type's
   * threshold; a smashing car throws it (twice the impulse that would stop them along the normal). */
  #dynamicContact(item, other, normal, closing) {
    if (!other?.racer || !item.body) return;
    const racer = other.racer;
    if (item.hitTimer >= 1 && closing > item.kind.thresholdSpeed) {
      item.hitBy = racer;
      item.hitTimer = 0;
    }
    if ((racer.effects?.counts?.smash ?? 0) > 0 && closing > 0) {
      const m1 = item.kind.body.mass; const m2 = other.mass ?? 1000;
      const j = 2 * closing / (1 / m1 + 1 / m2);
      item.body.applyCentralImpulse(this.world.vector(0, normal[0] * j, normal[1] * j, normal[2] * j));
      item.body.activate();
    }
  }

  /** Each frame (0x1400a9290): its hit's shake and sound, its body read for drawing. */
  #dynamicFrame(item, dt) {
    if (!item.body) return;
    item.hitTimer += dt;
    const racer = item.hitBy;
    if (racer) {
      item.hitBy = null;
      this.stats.hits++;
      const shake = item.kind.cameraShake;
      if (racer === this.race.player && shake && shake.magnitude > 0 && !((racer.effects?.counts?.smash ?? 0) > 0)) {
        this.race.chase?.shake({ magnitude: shake.magnitude, frequency: shake.frequency, falloff: shake.falloff,
          priority: 0, time: shake.falloff + shake.duration }, true);
      }
      if (item.kind.sfx) this.#sound(item.kind.sfx, item.bodyP);
    }
    if (!item.body.isActive()) return;
    const t = item.body.getWorldTransform();
    const o = t.getOrigin();
    const r = t.getRotation();
    const R = quatMatrix([r.x(), r.y(), r.z(), r.w()], item.bodyR);
    const c = [o.x(), o.y(), o.z()];
    const p = sub3(c, rotate(R, item.com));
    item.bodyP[0] = p[0]; item.bodyP[1] = p[1]; item.bodyP[2] = p[2];
    const v = item.body.getLinearVelocity();
    item.V[0] = v.x(); item.V[1] = v.y(); item.V[2] = v.z();
    this.#place(item, R, p);
    for (const part of item.kind.parts ?? []) part.mesh.instanceMatrix.needsUpdate = true;
    item.shape = worldShape(item.kind.shape, R, item.s, p);      // for explosions and missiles
    const lowest = this.world.mesh?.lowest ?? -Infinity;
    if (p[2] < lowest - FELL) {                       // fallen out of the world: gone (0x1400a9290)
      this.world.removeBody(item.body);
      item.body = null;
      this.#hide(item);
    }
  }

  // ---- what the power-ups do to them -----------------------------------------------------------------

  /** An explosion (ExplosionDB entry e) at pos: the breakables within its BreakableDist break, thrown
   * away from it (0x1400a2e50); dynamic props are pushed as cars are (VuExplosionManager 0x1402a1710). */
  explosion(pos, e) {
    if (!e || !this.items.length) return;
    const R = e.OuterRadius ?? 0;
    const breakDist = e.BreakableDist ?? 0;
    for (const item of this.items) {
      if (item.broken || !item.shape || (!item.kind.dynamic && breakDist <= 0)) continue;
      const s = item.shape;
      const d0 = Math.hypot(s.bc[0] - pos[0], s.bc[1] - pos[1], s.bc[2] - pos[2]) - s.br;
      if (d0 >= R) continue;
      const dist = obbDistance(s.obb, pos);
      if (dist >= R) continue;
      if (item.kind.dynamic) {
        this.#push(item, pos, dist, e.Impulse ?? {});
        continue;
      }
      if (dist < breakDist) {
        const away = normalize3(sub3(item.p, pos));
        const speed = (e.BreakableSpeed ?? 0) * MPH;
        this.#break(item, { velocity: away.map((a) => a * speed), cause: 'explosions' });
      }
    }
  }

  #push(item, pos, dist, I) {
    if (!item.body) return;
    const ramp = (x, a, b) => (x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a));
    const ti = ramp(dist, I.InnerRadius ?? 0, I.OuterRadius ?? 0);
    const s = ramp(item.kind.body.mass, I.MinMass ?? 0, I.MaxMass ?? 0);
    const dv = ((1 - s) * (I.MinMassImpulse ?? 0) + s * (I.MaxMassImpulse ?? 0)) * MPH * (1 - ti);
    if (!(dv > 0)) return;
    const d = sub3(item.bodyP, pos);
    const dir = normalize3([d[0], d[1], Math.max(Math.abs(d[2]), Math.hypot(d[0], d[1]))]);
    const v = item.body.getLinearVelocity();
    item.body.setLinearVelocity(this.world.vector(0, v.x() + dir[0] * dv, v.y() + dir[1] * dv, v.z() + dir[2] * dv));
    item.body.activate();
  }

  /** A missile's path p0 -> p1 (velocity v): the first prop it crosses breaks with the missile's
   * velocity (0x1400a32a0), or a dynamic one is pushed at a quarter of its speed, at least 45
   * degrees up (0x1400a85e0). True when it hit one (the missile ends there). */
  missileHit(p0, p1, v) {
    if (!this.items.length) return false;
    let best = null;
    let bestT = Infinity;
    const d = sub3(p1, p0);
    const length = Math.hypot(...d);
    const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    for (const item of this.#near(mid, length / 2)) {
      const t = segmentHits(item.shape, p0, p1);
      if (t !== null && t < bestT) { best = item; bestT = t; }
    }
    if (!best) return false;
    this.#hitByMissile(best, v);
    return true;
  }

  /** What a sweep from p0 to p1 `radius` wide passes through (0: a ray): the Death Bat's flight ray
   * (it keeps flying), the Earth Strike's sphere sweep (at most 16 owners), the lightning's bolt: each
   * gets OnHitByMissile with `velocity`. Returns how many it hit. */
  smash(p0, p1, radius = 0, velocity = ZERO, max = 16) {
    if (!this.items.length) return 0;
    const length = Math.hypot(...sub3(p1, p0));
    const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    const hits = [];
    for (const item of this.#near(mid, length / 2 + radius)) {
      if (segmentHits(item.shape, p0, p1, radius) !== null) hits.push(item);
      if (hits.length >= max) break;
    }
    for (const item of hits) this.#hitByMissile(item, velocity);
    return hits.length;
  }

  /** OnHitByMissile: a breakable breaks with the missile's velocity (0x1400a32a0); a dynamic prop is
   * pushed at a quarter of its speed, at least 45 degrees up (0x1400a85e0). */
  #hitByMissile(item, v) {
    if (!item.kind.dynamic) {
      this.#break(item, { velocity: [...v], cause: 'missiles' });
      return;
    }
    if (!item.body) return;
    const h = Math.hypot(v[0], v[1]);
    const up = Math.max(Math.abs(v[2]), h);
    const speed = Math.hypot(v[0], v[1], v[2]) * 0.25;
    const dir = normalize3([v[0], v[1], up]);
    const w = item.body.getLinearVelocity();
    item.body.setLinearVelocity(this.world.vector(0, w.x() + dir[0] * speed, w.y() + dir[1] * speed, w.z() + dir[2] * speed));
    item.body.activate();
  }

  /** The props whose shapes come within `r` of `p` (dynamic ones by their bodies' places). */
  *#near(p, r) {
    const stamp = ++this.stamp;
    const x0 = Math.floor((p[0] - r) / CELL); const x1 = Math.floor((p[0] + r) / CELL);
    const y0 = Math.floor((p[1] - r) / CELL); const y1 = Math.floor((p[1] + r) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (const item of this.grid.get(cellKey(x, y)) ?? []) {
          if (item.broken || item.stamp === stamp) continue;
          item.stamp = stamp;
          const s = item.shape;
          if (Math.hypot(s.bc[0] - p[0], s.bc[1] - p[1], s.bc[2] - p[2]) <= r + s.br) yield item;
        }
      }
    }
    for (const item of this.dynamic) {
      if (!item.body) continue;
      const s = item.shape;                         // where its body last was (#dynamicFrame)
      if (Math.hypot(s.bc[0] - p[0], s.bc[1] - p[1], s.bc[2] - p[2]) <= r + s.br) yield item;
    }
  }

  /** For trying things out: breaks every prop within `radius` of the player (or of `at`). */
  smashAround(radius = 30, at = null) {
    const p = at ?? this.race.player.physics.P;
    let n = 0;
    for (const item of this.items) {
      if (item.broken || item.kind.dynamic) continue;
      if (Math.hypot(item.p[0] - p[0], item.p[1] - p[1], item.p[2] - p[2]) <= radius) {
        this.#break(item, { racer: null, velocity: [0, 10, 0], cause: 'test' });
        n++;
      }
    }
    return n;
  }

  dispose() {
    this.world.stepHooks.delete(this.hook);
    this.npcs?.dispose();
    while (this.pieces.length) this.#dropBreak(this.pieces[0]);
    for (const kind of this.kinds) {
      for (const piece of kind.pieceTemplate ?? []) for (const part of piece.parts) part.geometry.dispose();
    }
    this.group.removeFromParent();
    const done = new Set();
    this.group.traverse((node) => {
      if (!node.isMesh) return;
      node.geometry?.dispose();
      for (const m of [node.material].flat()) {
        if (!m || done.has(m)) continue;
        done.add(m);
        for (const key of ['map', 'emissiveMap', 'normalMap']) m[key]?.dispose?.();
        m.dispose?.();
      }
      if (node.isInstancedMesh) node.dispose();
    });
    this.items = [];
    this.dynamic = [];
    this.grid.clear();
  }
}

/** What the car's contact callback (0x140027100) would see of a prop it touches here (no physics
 * contact): a touch with the normal pointing at the car and the speed they close at along it, for
 * the nitro's crash and the ice's shatter (car-effects.js, effects/victims.js); `soft` for a prop
 * without a threshold (ext 0x1000), which doesn't shatter the ice. This browser's cars only (another
 * browser's car crashes there, and its crash comes with its states). */
function touched(racer, item, n, V) {
  if (racer.remote) return;
  item.toucher ??= { breakable: item, soft: !item.kind.ragdoll && !(item.kind.thresholdSpeed > FLT_EPSILON) };
  racer.physics.contact(item.toucher, [n[0], n[1], n[2]], -dot3(V, n));
}

// ---- shapes ---------------------------------------------------------------------------------------------

/** A kind's shape where an item stands (scale applied, as the game scales its collision): the shape
 * itself, its box (for explosions: the shape's own bounds, 0x14024e310) and its bounding sphere. */
function worldShape(shape, R, s, p) {
  const axes = [[R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]];
  const c = add3(p, rotate(R, mul3(shape.offset ?? ZERO, s)));
  if (shape.type === 'box') {
    const half = [0, 1, 2].map((i) => Math.abs(shape.size[i] * s[i]) / 2);
    const obb = { c, a: axes, e: half };
    return { type: 'box', c, half, obb, bc: c, br: Math.hypot(...half) };
  }
  if (shape.type === 'sphere') {
    const radius = shape.radius * Math.max(...s.map(Math.abs));
    return { type: 'sphere', c, radius, obb: { c, a: axes, e: [radius, radius, radius] }, bc: c, br: radius };
  }
  if (shape.type === 'cylinder') {
    const k = shape.axis;
    const others = [0, 1, 2].filter((i) => i !== k);
    const radius = shape.radius * Math.max(...others.map((i) => Math.abs(s[i])));
    const halfHeight = (shape.height * Math.abs(s[k])) / 2;
    const dir = axes[k];
    const e = [radius, radius, radius];
    e[k] = halfHeight;
    return { type: 'cylinder', c, radius, halfHeight, dir, p0: sub3(c, scale3(dir, halfHeight)), p1: add3(c, scale3(dir, halfHeight)),
      obb: { c, a: axes, e }, bc: c, br: Math.hypot(radius, halfHeight) };
  }
  // a triangle mesh: its vertices where they stand
  const local = shape.vertices;
  const n = local.length / 3;
  const vertices = new Float64Array(local.length);
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const v = [local[i * 3] * s[0], local[i * 3 + 1] * s[1], local[i * 3 + 2] * s[2]];
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    const w = add3(p, rotate(R, v));
    vertices[i * 3] = w[0]; vertices[i * 3 + 1] = w[1]; vertices[i * 3 + 2] = w[2];
  }
  const middle = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  const e = [0, 1, 2].map((k) => (hi[k] - lo[k]) / 2);
  const bc = add3(p, rotate(R, middle));
  return { type: 'mesh', vertices, triangles: shape.triangles, obb: { c: bc, a: axes, e }, bc, br: Math.hypot(...e) };
}

/** Whether a (car's) box touches a shape; the contact's normal (pointing at the box) or null. For
 * a mesh, of the triangles it touches the one it drives into the most (V: its velocity). */
function touch(box, shape, V, out) {
  if (shape.type === 'box') return boxBox(box, shape.obb, out);
  if (shape.type === 'sphere') {
    const q = closestOnBox(box, shape.c, TMP_Q);
    const d = sub3(q, shape.c);
    const l = Math.hypot(...d);
    if (l > shape.radius) return null;
    return setNormal(out, l > 1e-6 ? scale3(d, 1 / l) : sub3(box.c, shape.c), V);
  }
  if (shape.type === 'cylinder') {
    // the axis's nearest point to the box (the distance is convex along it), within the radius
    let lo = 0; let hi = 1;
    const at = (t) => pointBoxDistance(box, lerp3(shape.p0, shape.p1, t));
    for (let k = 0; k < 20; k++) {
      const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3;
      if (at(m1) < at(m2)) hi = m2; else lo = m1;
    }
    const s = lerp3(shape.p0, shape.p1, (lo + hi) / 2);
    const q = closestOnBox(box, s, TMP_Q);
    const d = sub3(q, s);
    const l = Math.hypot(...d);
    if (l > shape.radius) return null;
    if (l > 1e-6) return setNormal(out, scale3(d, 1 / l), V);
    const toBox = sub3(box.c, s);
    return setNormal(out, sub3(toBox, scale3(shape.dir, dot3(toBox, shape.dir))), V);
  }
  // a mesh
  let best = null;
  let bestDot = Infinity;
  const W = shape.vertices;
  const T = shape.triangles;
  const reach = [0, 1, 2].map((k) => box.e[0] * Math.abs(box.a[0][k]) + box.e[1] * Math.abs(box.a[1][k]) + box.e[2] * Math.abs(box.a[2][k]));
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3; const b = T[t + 1] * 3; const c = T[t + 2] * 3;
    let outside = false;
    for (let k = 0; k < 3 && !outside; k++) {
      const mn = Math.min(W[a + k], W[b + k], W[c + k]); const mx = Math.max(W[a + k], W[b + k], W[c + k]);
      outside = mn > box.c[k] + reach[k] || mx < box.c[k] - reach[k];
    }
    if (outside) continue;
    const v0 = [W[a], W[a + 1], W[a + 2]]; const v1 = [W[b], W[b + 1], W[b + 2]]; const v2 = [W[c], W[c + 1], W[c + 2]];
    if (!boxTriangle(box, v0, v1, v2)) continue;
    let n = normalize3(cross3(sub3(v1, v0), sub3(v2, v0)));
    if (dot3(n, sub3(box.c, v0)) < 0) n = scale3(n, -1);     // facing the car
    const into = dot3(n, V);
    if (into < bestDot) { bestDot = into; best = n; }
  }
  if (!best) return null;
  out[0] = best[0]; out[1] = best[1]; out[2] = best[2];
  return out;
}

function setNormal(out, n, V) {
  let l = Math.hypot(n[0], n[1], n[2]);
  if (l < 1e-9) {                                   // no direction: against the motion
    n = scale3(V, -1);
    l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-9) { n = [0, 0, 1]; l = 1; }
  }
  out[0] = n[0] / l; out[1] = n[1] / l; out[2] = n[2] / l;
  return out;
}

/** Two boxes: the separating axis test (15 axes); the axis they overlap the least along (pointing
 * from b at a), or null. */
function boxBox(a, b, out) {
  let best = Infinity;
  const t = sub3(b.c, a.c);
  const test = (L) => {
    const l = Math.hypot(L[0], L[1], L[2]);
    if (l < 1e-6) return true;
    const x = L[0] / l; const y = L[1] / l; const z = L[2] / l;
    let ra = 0; let rb = 0;
    for (let i = 0; i < 3; i++) {
      ra += a.e[i] * Math.abs(a.a[i][0] * x + a.a[i][1] * y + a.a[i][2] * z);
      rb += b.e[i] * Math.abs(b.a[i][0] * x + b.a[i][1] * y + b.a[i][2] * z);
    }
    const d = t[0] * x + t[1] * y + t[2] * z;
    const overlap = ra + rb - Math.abs(d);
    if (overlap < 0) return false;
    if (overlap < best) {
      best = overlap;
      const sign = d > 0 ? -1 : 1;                  // from b towards a
      out[0] = x * sign; out[1] = y * sign; out[2] = z * sign;
    }
    return true;
  };
  for (let i = 0; i < 3; i++) if (!test(a.a[i]) || !test(b.a[i])) return null;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!test(cross3(a.a[i], b.a[j]))) return null;
  return out;
}

/** A box and a triangle overlap (the separating axis test: 13 axes). */
function boxTriangle(box, v0, v1, v2) {
  const p = [sub3(v0, box.c), sub3(v1, box.c), sub3(v2, box.c)];
  const edges = [sub3(v1, v0), sub3(v2, v1), sub3(v0, v2)];
  const axes = [...box.a, cross3(edges[0], edges[1])];
  for (const a of box.a) for (const e of edges) axes.push(cross3(a, e));
  for (const L of axes) {
    if (Math.abs(L[0]) + Math.abs(L[1]) + Math.abs(L[2]) < 1e-9) continue;
    const d0 = dot3(p[0], L); const d1 = dot3(p[1], L); const d2 = dot3(p[2], L);
    const r = box.e[0] * Math.abs(dot3(box.a[0], L)) + box.e[1] * Math.abs(dot3(box.a[1], L)) + box.e[2] * Math.abs(dot3(box.a[2], L));
    if (Math.min(d0, d1, d2) > r || Math.max(d0, d1, d2) < -r) return false;
  }
  return true;
}

function closestOnBox(box, p, out) {
  const d = sub3(p, box.c);
  out[0] = box.c[0]; out[1] = box.c[1]; out[2] = box.c[2];
  for (let i = 0; i < 3; i++) {
    const a = box.a[i];
    const k = Math.max(-box.e[i], Math.min(box.e[i], dot3(d, a)));
    out[0] += a[0] * k; out[1] += a[1] * k; out[2] += a[2] * k;
  }
  return out;
}

function pointBoxDistance(box, p) {
  const d = sub3(p, box.c);
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const over = Math.abs(dot3(d, box.a[i])) - box.e[i];
    if (over > 0) sum += over * over;
  }
  return Math.sqrt(sum);
}

/** How far a point is from a shape's box (0 inside): the explosion's distance. */
function obbDistance(obb, p) {
  return pointBoxDistance(obb, p);
}

/** Where along p0 -> p1 (0..1) a segment (swept `pad` wide) first meets a shape, or null. */
function segmentHits(shape, p0, p1, pad = 0) {
  if (!shape) return null;
  if (shape.type === 'mesh' && pad === 0) {
    let best = null;
    const W = shape.vertices; const T = shape.triangles;
    const d = sub3(p1, p0);
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3; const b = T[t + 1] * 3; const c = T[t + 2] * 3;
      const hit = segmentTriangle(p0, d, [W[a], W[a + 1], W[a + 2]], [W[b], W[b + 1], W[b + 2]], [W[c], W[c + 1], W[c + 2]]);
      if (hit !== null && (best === null || hit < best)) best = hit;
    }
    return best;
  }
  if (shape.type === 'cylinder' || shape.type === 'sphere') {
    // the distance to the axis (or the centre) along the segment is convex: its least, within the radius
    const r = shape.radius + pad;
    const dist = shape.type === 'sphere' ? (q) => Math.hypot(...sub3(q, shape.c)) : (q) => pointSegmentDistance(q, shape.p0, shape.p1);
    let lo = 0; let hi = 1;
    for (let k = 0; k < 24; k++) {
      const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3;
      if (dist(lerp3(p0, p1, m1)) < dist(lerp3(p0, p1, m2))) hi = m2; else lo = m1;
    }
    return dist(lerp3(p0, p1, (lo + hi) / 2)) <= r ? (lo + hi) / 2 : null;
  }
  // a box (or a mesh's box, for a wide sweep): the slab test in its own axes, grown by the sweep
  const obb = shape.obb;
  let t0 = 0; let t1 = 1;
  const o = sub3(p0, obb.c);
  const d = sub3(p1, p0);
  for (let i = 0; i < 3; i++) {
    const a = obb.a[i];
    const oi = dot3(o, a); const di = dot3(d, a); const e = obb.e[i] + pad;
    if (Math.abs(di) < 1e-12) {
      if (Math.abs(oi) > e) return null;
      continue;
    }
    let ta = (-e - oi) / di; let tb = (e - oi) / di;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

function segmentTriangle(o, d, a, b, c) {
  const e1 = sub3(b, a); const e2 = sub3(c, a);
  const p = cross3(d, e2);
  const det = dot3(e1, p);
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const s = sub3(o, a);
  const u = dot3(s, p) * inv;
  if (u < 0 || u > 1) return null;
  const q = cross3(s, e1);
  const v = dot3(d, q) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = dot3(e2, q) * inv;
  return t >= 0 && t <= 1 ? t : null;
}

function pointSegmentDistance(q, a, b) {
  const ab = sub3(b, a);
  const l2 = dot3(ab, ab);
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot3(sub3(q, a), ab) / l2)) : 0;
  return Math.hypot(...sub3(q, add3(a, scale3(ab, t))));
}

// ---- matrices ------------------------------------------------------------------------------------------

/** A unit quaternion (x, y, z, w) as a rotation matrix, row-major (its columns the X, Y, Z axes). */
function quatMatrix(q, out = new Array(9)) {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
  out[6] = 2 * (x * z - y * w); out[7] = 2 * (y * z + x * w); out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

/** The game's Euler angles (x, y, z) as R = Rz Ry Rx, row-major (0x140263830's rotation). */
function eulerMatrix(a, out) {
  const cx = Math.cos(a[0]); const sx = Math.sin(a[0]);
  const cy = Math.cos(a[1]); const sy = Math.sin(a[1]);
  const cz = Math.cos(a[2]); const sz = Math.sin(a[2]);
  out[0] = cz * cy; out[1] = cz * sy * sx - sz * cx; out[2] = cz * sy * cx + sz * sx;
  out[3] = sz * cy; out[4] = sz * sy * sx + cz * cx; out[5] = sz * sy * cx - cz * sx;
  out[6] = -sy; out[7] = cy * sx; out[8] = cy * cx;
  return out;
}

const MAP = [0, 2, 1];
const SIGN = [-1, 1, 1];

/** Rotation R (row-major), position p and scale s in the game's axes as a scene matrix. */
function sceneMatrix(R, p, s, out) {
  const e = out.elements;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) e[j * 4 + i] = SIGN[i] * SIGN[j] * R[MAP[i] * 3 + MAP[j]] * s[MAP[j]];
  }
  e[3] = 0; e[7] = 0; e[11] = 0; e[15] = 1;
  e[12] = -p[0]; e[13] = p[2]; e[14] = p[1];
  return out;
}

/** A frame as the game's matrices lay it out (rows X, Y, Z, position), for the particle effects. */
function frame16(R, p) {
  return [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, p[0], p[1], p[2], 1];
}

/** The hit's frame (0x14024eae0): X = f x up, Y = f, Z = X x f; the world's axes when f is none
 * or straight up. Rows X, Y, Z. */
function basis(f) {
  const X = cross3(f, [0, 0, 1]);
  const Z = cross3(X, f);
  const lx = Math.hypot(...X); const lf = Math.hypot(...f); const lz = Math.hypot(...Z);
  if (lx * lx < 1.1754944e-38 || lf * lf < 1.1754944e-38 || lz * lz < 1.1754944e-38) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return [scale3(X, 1 / lx), scale3(f, 1 / lf), scale3(Z, 1 / lz)];
}

function cellKey(x, y) { return (x + 32768) * 65536 + (y + 32768); }
function rotate(R, v) {
  return [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
}
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function mul3(a, b) { return [a[0] * b[0], a[1] * b[1], a[2] * b[2]]; }
function scale3(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function normalize3(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

const ONE = [1, 1, 1];
const TMP_M = new THREE.Matrix4();
const TMP_M2 = new THREE.Matrix4();
const TMP_R = new Array(9);
const TMP_N = [0, 0, 0];
const TMP_Q = [0, 0, 0];
const TMP_BOX = { c: [0, 0, 0], a: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], e: [0, 0, 0] };
