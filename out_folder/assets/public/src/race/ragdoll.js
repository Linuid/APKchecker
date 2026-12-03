// Ragdolls (RagdollDB, the game's VuRagdoll): bodies joined by joints that something tumbles as,
// here the driver thrown out of a crashed car, the ball and chain a car tows, the remote control's
// antenna.
// - A body is a capsule lying along its own X axis (Radius; Height: between the middles of its
//   round ends), or a ball where Height is 0, at its place in the model (Pos; Rot turned about X,
//   then Y, then Z), damped (LinearDamping, AngularDamping), its surface's friction.
// - The joints, at their places in the model: cone-twists (Swing1Limit, Swing2Limit and
//   TwistLimit degrees, the twist about the joint's X axis), hinges (LowLimit to HighLimit degrees
//   about its Z axis) and ball joints. A ball joint with no second body (BodyB none: the shark's)
//   holds its body to the world, at the point where it is when the ragdoll starts (0x140297950
//   joins it to Bullet's fixed body; the start, 0x14029a860, puts the joint's world end there).
// - A skinned model follows its ragdoll: each body's Bone stays where it sat against the body in
//   the model's resting pose.
// A crash throws the driver out (VuDriverEntity's "Ragdoll" state, B_victims 3.5): the driver's
// ragdoll ("Driver") starts where the bones are as the driver sits, moving as the car does plus
// 10 mph up, each body spinning at random up to a turn a second about each of the car's axes. The
// race camera follows its Torso; the car's recovery puts the driver back in the seat.
// Here ragdolls touch only the track (each starts where its own car is).
import * as THREE from 'three';
import { fromScene, multiply, offset, toScene } from './space.js';

const DEG = Math.PI / 180;
const MPH = 0.44704;
const DRIVER = 'Driver';            // DriverDB Default Ragdoll Type
const CAMERA_TARGET = 'Torso';      // DriverDB's Camera Target "Pelvis" names no body: its first one

export class Ragdoll {
  /** world: the race's PhysicsWorld; def: a RagdollDB entry; friction: its SurfaceType's. Its
   * bodies and joints are made at once and kept out of the world until it starts. */
  constructor(world, def, friction = 0.5) {
    const { Ammo } = world;
    this.world = world;
    this.def = def;
    this.bodies = new Map();          // name -> { body, bind (its place in the model), bone }
    this.joints = [];
    this.welds = new Map();           // a body it is welded to -> the weld
    this.anchors = [];                // ball joints to the world: { joint, name, pivot (in the body) }
    this.active = false;
    const t = (this.t = world.keep(new Ammo.btTransform()));
    this.t2 = world.keep(new Ammo.btTransform());
    this.q = world.keep(new Ammo.btQuaternion(0, 0, 0, 1));
    for (const b of def.Bodies ?? []) {
      const shape = world.keep(b.Height > 0 ? new Ammo.btCapsuleShapeX(b.Radius, b.Height) : new Ammo.btSphereShape(b.Radius));
      const inertia = world.keep(new Ammo.btVector3(0, 0, 0));
      shape.calculateLocalInertia(b.Mass, inertia);
      const body = world.addBody(b.Mass, shape, inertia, 'thrown');
      body.setDamping(def.LinearDamping ?? 0, def.AngularDamping ?? 0);
      body.setSleepingThresholds(def.LinearSleepingThreshold ?? 0, def.AngularSleepingThreshold ?? 0);
      body.setFriction(friction);
      body.setActivationState(4);                 // never sleeps
      // small and fast: kept from passing through the track between steps
      body.setCcdMotionThreshold(b.Radius);
      body.setCcdSweptSphereRadius(b.Radius * 0.8);
      world.park(body, true);
      this.bodies.set(b.Name, { body, bind: offset(b.Pos, b.Rot), bone: b.Bone });
    }
    // a joint's frame in each of its two bodies: where it sits in the model, seen from the body
    const frames = (j) => {
      const a = this.bodies.get(j.BodyA);
      const b = this.bodies.get(j.BodyB);
      if (!a || !b) return null;
      const place = offset(j.Pos, j.Rot);
      return [a, b, multiply(invert(a.bind), place), multiply(invert(b.bind), place)];
    };
    const add = (joint) => {
      world.keep(joint);
      world.addConstraint(joint);                 // joined bodies don't collide with each other
      world.park(joint, true);
      this.joints.push(joint);
    };
    for (const j of def.ConeTwistConstraints ?? []) {
      const f = frames(j);
      if (!f) continue;
      const joint = new Ammo.btConeTwistConstraint(f[0].body, f[1].body, this.#transform(f[2], t), this.#transform(f[3], this.t2));
      joint.setLimit(3, (j.TwistLimit ?? 0) * DEG);
      joint.setLimit(4, (j.Swing2Limit ?? 0) * DEG);
      joint.setLimit(5, (j.Swing1Limit ?? 0) * DEG);
      add(joint);
    }
    for (const j of def.HingeConstraints ?? []) {
      const f = frames(j);
      if (!f) continue;
      const joint = new Ammo.btHingeConstraint(f[0].body, f[1].body, this.#transform(f[2], t), this.#transform(f[3], this.t2));
      joint.setLimit((j.LowLimit ?? 0) * DEG, (j.HighLimit ?? 0) * DEG, 0.9, 0.3, 1);
      add(joint);
    }
    for (const j of def.Point2PointConstraints ?? []) {
      const a = this.bodies.get(j.BodyA);
      if (a && !this.bodies.get(j.BodyB)) {
        const local = multiply(invert(a.bind), offset(j.Pos));
        const pivot = [local[12], local[13], local[14]];
        const joint = new Ammo.btPoint2PointConstraint(a.body, world.vector(0, ...pivot));
        add(joint);
        this.anchors.push({ joint, name: j.BodyA, pivot });
        continue;
      }
      const f = frames(j);
      if (!f) continue;
      const pivot = (m, slot) => world.vector(slot, m[12], m[13], m[14]);
      add(new Ammo.btPoint2PointConstraint(f[0].body, f[1].body, pivot(f[2], 0), pivot(f[3], 1)));
    }
  }

  /** Starts it: each body at poses[name] (a matrix, game axes), or else at `model` (where the
   * ragdoll's model is) times its place in the model; moving at V (or V(position)) and turning at
   * W (world axes). */
  start(poses, V, W, model = null) {
    const body0 = this.bodies.values().next().value;
    if (!body0) return;
    for (const [name, part] of this.bodies) {
      const m = poses?.[name] ?? (model ? multiply(model, part.bind, TMP_M) : null);
      if (!m) continue;
      const t = this.#transform(m, this.t);
      const body = part.body;
      body.setWorldTransform(t);
      body.getMotionState().setWorldTransform(t);
      const v = typeof V === 'function' ? V([m[12], m[13], m[14]]) : V;
      body.setLinearVelocity(this.world.vector(0, v[0], v[1], v[2]));
      body.setAngularVelocity(this.world.vector(1, W[0], W[1], W[2]));
      body.clearForces();
      this.world.park(body, false);
    }
    // the ball joints to the world hold their bodies where they now are
    for (const { joint, name, pivot } of this.anchors) {
      const m = this.matrix(name, TMP_M);
      const p = [0, 1, 2].map((i) => m[i] * pivot[0] + m[4 + i] * pivot[1] + m[8 + i] * pivot[2] + m[12 + i]);
      joint.setPivotB(this.world.vector(0, p[0], p[1], p[2]));
    }
    for (const joint of this.joints) this.world.park(joint, false);
    this.active = true;
  }

  /** Welds body `name` to another rigid body (a car's) where the model's origin sits against it:
   * `frame` (a matrix in the other body's frame). Every freedom locked (a 6-DoF joint with its
   * limits at 0). */
  weld(other, name, frame) {
    const part = this.bodies.get(name);
    if (!part) return;
    let weld = this.welds.get(other);
    if (!weld) {
      const { Ammo } = this.world;
      weld = new Ammo.btGeneric6DofConstraint(other, part.body, this.#transform(frame, this.t), this.#transform(invert(part.bind), this.t2), true);
      const zero = this.world.vector(0, 0, 0, 0);
      weld.setLinearLowerLimit(zero);
      weld.setLinearUpperLimit(zero);
      weld.setAngularLowerLimit(zero);
      weld.setAngularUpperLimit(zero);
      this.world.keep(weld);
      this.world.addConstraint(weld);
      this.welds.set(other, weld);
    }
    this.world.park(weld, false);
  }

  /** Out of the world until started again. */
  stop() {
    for (const weld of this.welds.values()) this.world.park(weld, true);
    for (const joint of this.joints) this.world.park(joint, true);
    for (const part of this.bodies.values()) this.world.park(part.body, true);
    this.active = false;
  }

  /** A body's matrix now (game axes). */
  matrix(name, out = new Array(16)) {
    const t = this.bodies.get(name).body.getWorldTransform();
    const o = t.getOrigin();
    const q = t.getRotation();
    return rigid([o.x(), o.y(), o.z()], [q.x(), q.y(), q.z(), q.w()], out);
  }

  position(name) {
    const o = this.bodies.get(name).body.getWorldTransform().getOrigin();
    return [o.x(), o.y(), o.z()];
  }

  velocity(name) {
    const v = this.bodies.get(name).body.getLinearVelocity();
    return [v.x(), v.y(), v.z()];
  }

  /** A btTransform set to a matrix (game axes; any scale left out). */
  #transform(m, t) {
    const q = quaternionOf(m, TMP_Q);
    t.setIdentity();
    t.setOrigin(this.world.vector(3, m[12], m[13], m[14]));
    this.q.setValue(q[0], q[1], q[2], q[3]);
    t.setRotation(this.q);
    return t;
  }
}

/** A skinned model (three.js) following a ragdoll: each body's bone kept where it sat against the
 * body with the model at rest. Bones without a body follow their parents. */
export class RagdollRig {
  constructor(root, ragdoll) {
    this.links = [];
    let mesh = null;
    root.traverse((n) => {
      if (!n.isSkinnedMesh) return;
      n.frustumCulled = false;          // its bones go wherever the ragdoll does
      mesh ??= n;
    });
    const skeleton = mesh?.skeleton;
    if (!skeleton) return;
    for (const [name, part] of ragdoll.bodies) {
      const i = skeleton.bones.findIndex((b) => b.name === part.bone);
      if (i < 0) continue;
      const bone = skeleton.bones[i];
      // the bone at rest in the model (scene axes) is its inverse bind matrix's inverse, so the
      // body against the bone is K = (inverse bind matrix) (the body's place in the model)
      const place = new THREE.Matrix4().fromArray(toScene(part.bind, new Array(16)));
      const K = skeleton.boneInverses[i].clone().multiply(place);
      let depth = 0;
      for (let n = bone.parent; n; n = n.parent) depth++;
      this.links.push({ name, bone, K, back: K.clone().invert(), depth });
    }
    this.links.sort((a, b) => a.depth - b.depth);
  }

  /** Where each body starts: against its bone as it is posed now (matrices, game axes). */
  starts() {
    const out = {};
    for (const l of this.links) {
      l.bone.updateWorldMatrix(true, false);
      out[l.name] = fromScene(TMP_A.multiplyMatrices(l.bone.matrixWorld, l.K).elements, new Array(16));
    }
    return out;
  }

  /** The bones' own positions and turns, to put back afterwards. */
  save() {
    return this.links.map((l) => [l.bone.position.clone(), l.bone.quaternion.clone()]);
  }

  restore(saved) {
    this.links.forEach((l, i) => {
      if (!saved?.[i]) return;
      l.bone.position.copy(saved[i][0]);
      l.bone.quaternion.copy(saved[i][1]);
    });
  }

  /** Poses the bones where the bodies are, the bodies seen through `correction` (a matrix, game
   * axes: from where the car is in the physics to where it is drawn) if given. */
  follow(ragdoll, correction = null) {
    for (const l of this.links) {
      let m = ragdoll.matrix(l.name, TMP_M);
      if (correction) m = multiply(correction, m, TMP_M);
      TMP_A.fromArray(toScene(m, TMP_S)).multiply(l.back);         // the bone's world matrix
      const parent = l.bone.parent;
      parent.updateWorldMatrix(true, false);
      TMP_B.copy(parent.matrixWorld).invert().multiply(TMP_A);
      TMP_B.decompose(l.bone.position, l.bone.quaternion, TMP_SCALE);   // its own scale kept
      l.bone.updateMatrixWorld(true);
    }
  }
}

/** The race's ragdolls: the drivers thrown out, and the ones the power-ups hang on cars. */
export class Ragdolls {
  constructor(race) {
    this.race = race;
    this.thrown = new Map();          // racer -> { ragdoll, rig, saved } while its driver flies
    this.kits = new Map();            // racer -> { name -> Ragdoll }, made when first needed
    this.followers = new Set();       // () => void: models posed from their ragdolls when drawn
  }

  /** Racer's ragdoll `name` (RagdollDB), made the first time and kept for the race. */
  kit(racer, name) {
    let kits = this.kits.get(racer);
    if (!kits) this.kits.set(racer, (kits = {}));
    if (!kits[name]) {
      const def = this.race.rules.ragdolls?.[name];
      if (!def) return null;
      kits[name] = new Ragdoll(this.race.world, def, this.race.physicsData.surfaces?.[def.SurfaceType] ?? 0.5);
    }
    return kits[name];
  }

  /** A crash throws the driver out. */
  start(racer) {
    if (this.thrown.has(racer) || !racer.driverRoot) return;
    const ragdoll = this.kit(racer, DRIVER);
    if (!ragdoll) return;
    racer.rig ??= new RagdollRig(racer.driverRoot, ragdoll);
    const rig = racer.rig;
    if (!rig.links.length) return;
    racer.root.updateMatrixWorld(true);
    const car = racer.physics;
    const R = car.R;
    const spin = () => (2 * Math.random() - 1) * 2 * Math.PI;
    const w = [spin(), spin(), spin()];
    const W = [0, 1, 2].map((i) => R[i * 3] * w[0] + R[i * 3 + 1] * w[1] + R[i * 3 + 2] * w[2]);
    const saved = rig.save();
    ragdoll.start(rig.starts(), [car.V[0], car.V[1], car.V[2] + 10 * MPH], W);
    racer.ragdolled = true;                       // its animation stops (racer.js)
    this.thrown.set(racer, { ragdoll, rig, saved });
  }

  /** The driver back in the seat. */
  end(racer) {
    const r = this.thrown.get(racer);
    if (!r) return;
    r.ragdoll.stop();
    r.rig.restore(r.saved);
    racer.ragdolled = false;
    this.thrown.delete(racer);
  }

  /** The thrown driver the camera follows: { position(), velocity() } (game axes), or null. */
  of(racer) {
    const r = this.thrown.get(racer);
    if (!r) return null;
    const name = r.ragdoll.bodies.has(CAMERA_TARGET) ? CAMERA_TARGET : r.ragdoll.bodies.keys().next().value;
    return { position: () => r.ragdoll.position(name), velocity: () => r.ragdoll.velocity(name) };
  }

  /** Each frame drawn, after the cars are placed: the thrown drivers' bones and the hung models. */
  update() {
    for (const r of this.thrown.values()) r.rig.follow(r.ragdoll);
    for (const follow of this.followers) follow();
  }

  dispose() {
    for (const racer of [...this.thrown.keys()]) this.end(racer);
    this.followers.clear();
    this.kits.clear();                            // the world frees their bodies and joints
  }
}

/** The inverse of a rigid matrix (rotation and translation; columns). */
export function invert(m, out = new Array(16)) {
  // the rotation's transpose; the translation turned back
  const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; out[3] = 0;
  out[4] = r[3]; out[5] = r[4]; out[6] = r[5]; out[7] = 0;
  out[8] = r[6]; out[9] = r[7]; out[10] = r[8]; out[11] = 0;
  const [x, y, z] = [m[12], m[13], m[14]];
  out[12] = -(out[0] * x + out[4] * y + out[8] * z);
  out[13] = -(out[1] * x + out[5] * y + out[9] * z);
  out[14] = -(out[2] * x + out[6] * y + out[10] * z);
  out[15] = 1;
  return out;
}

/** A matrix's rotation as a quaternion [x, y, z, w] (its columns made unit length first). */
function quaternionOf(m, out) {
  const len = (i) => Math.hypot(m[i], m[i + 1], m[i + 2]) || 1;
  const [sx, sy, sz] = [len(0), len(4), len(8)];
  const m00 = m[0] / sx; const m10 = m[1] / sx; const m20 = m[2] / sx;
  const m01 = m[4] / sy; const m11 = m[5] / sy; const m21 = m[6] / sy;
  const m02 = m[8] / sz; const m12 = m[9] / sz; const m22 = m[10] / sz;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    out[3] = 0.25 / s; out[0] = (m21 - m12) * s; out[1] = (m02 - m20) * s; out[2] = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    out[3] = (m21 - m12) / s; out[0] = 0.25 * s; out[1] = (m01 + m10) / s; out[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    out[3] = (m02 - m20) / s; out[0] = (m01 + m10) / s; out[1] = 0.25 * s; out[2] = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    out[3] = (m10 - m01) / s; out[0] = (m02 + m20) / s; out[1] = (m12 + m21) / s; out[2] = 0.25 * s;
  }
  return out;
}

/** A matrix from a position and a quaternion. */
function rigid(p, q, out) {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y + z * w); out[2] = 2 * (x * z - y * w); out[3] = 0;
  out[4] = 2 * (x * y - z * w); out[5] = 1 - 2 * (x * x + z * z); out[6] = 2 * (y * z + x * w); out[7] = 0;
  out[8] = 2 * (x * z + y * w); out[9] = 2 * (y * z - x * w); out[10] = 1 - 2 * (x * x + y * y); out[11] = 0;
  out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
  return out;
}

const TMP_M = new Array(16);
const TMP_S = new Array(16);
const TMP_Q = [0, 0, 0, 1];
const TMP_A = new THREE.Matrix4();
const TMP_B = new THREE.Matrix4();
const TMP_SCALE = new THREE.Vector3();
