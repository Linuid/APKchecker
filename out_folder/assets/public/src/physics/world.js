// The race's physics world, set up as the game's (VuDynamics on Bullet): gravity of two g down Z,
// the track's static collision as one triangle mesh, the cars as boxes, and a fixed step of
// 1/90 s (the Windows build's; at most 6 a frame, the rest of a long frame dropped).
//
// Each step goes the way the game's own stepSimulation does: every car puts in its forces and
// impulses (its chassis, engine and suspension, car.js), then Bullet moves everything one step
// and clears the forces. Everything here is in the game's axes: X right, Y forward, Z up.
//
// What collides with what (Bullet's collision groups): the track with everything; cars with each
// other, props and drivers thrown out; a car put back on the track after a crash (or the
// Skeleton's ghost) touches only the track. Loose things (the beach balls) bounce off the track
// and each other; what they do to cars is up to them. A thrown driver, a ball and chain or an
// antenna ("thrown") touches only the track too: it starts where its own car is.
// Online another browser's car ("remote", race/net-race.js) is a car to everything but the other
// browsers' cars: two of them bumping here is nothing (their own browsers say what they do).
export const GROUP = { track: 1, car: 2, ghost: 4, prop: 8, ragdoll: 16, loose: 32, thrown: 16, remote: 64 };
const MASK = { track: -1, car: 1 | 2 | 8 | 16 | 64, ghost: 1, prop: 1 | 2 | 8 | 16 | 64, ragdoll: 1 | 2 | 8 | 16 | 64, loose: 1 | 32, thrown: 1,
  remote: 1 | 2 | 8 | 16 };

const ZERO = [0, 0, 0];
const CF_CUSTOM_MATERIAL_CALLBACK = 8;
const ON_EDGE = 0.01;                 // m: a contact this close to a real edge keeps its own normal

// The game's contact fix for the track's triangles: every body it adds to its world gets
// CF_CUSTOM_MATERIAL_CALLBACK (0x140237ce0), and its gContactAddedCallback (0x14031c5a0 ->
// 0x14031cc30 -> 0x140352c30) turns the normal of a contact with a collision mesh to the
// triangle's face normal unless the contact is within 1 cm of one of the triangle's real edges
// (the collision mesh's edge flags). So a box sliding over the seam between two triangles of a
// smooth surface (a ramp's foot, tiles meeting) isn't stopped as if by a wall. Ammo's callback is a
// table slot made once; it serves the world of the race being run.
let edgeCallback = null;
let edgeWorld = null;
function onContactAdded(cp, wrap0, part0, index0, wrap1, part1, index1) {
  edgeWorld?.edgeContact(cp, wrap0, index0, wrap1, index1);
  return 0;
}

export class PhysicsWorld {
  /** mesh: the track's CollisionMesh; world: physics.json's world; grip: the friction of each of
   * the mesh's surfaces (by index). */
  constructor(Ammo, mesh, world, grip) {
    this.Ammo = Ammo;
    this.mesh = mesh;
    this.grip = grip;
    this.gravity = world.gravity;
    this.fixedStep = world.fixedStep;
    this.maxSubSteps = world.maxSubSteps;
    this.objects = [];                        // what to hand back to Ammo when the race ends
    const keep = (o) => { this.objects.push(o); return o; };
    this.keep = keep;
    const config = keep(new Ammo.btDefaultCollisionConfiguration());
    const dispatcher = keep(new Ammo.btCollisionDispatcher(config));
    this.dispatcher = dispatcher;
    this.owners = new Map();                  // a body's address -> what it is (a car, a prop...)
    const broadphase = keep(new Ammo.btDbvtBroadphase());
    const solver = keep(new Ammo.btSequentialImpulseConstraintSolver());
    this.world = keep(new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, config));
    this.v = [0, 1, 2, 3].map(() => keep(new Ammo.btVector3(0, 0, 0)));   // scratch vectors
    this.world.setGravity(this.vector(0, ...world.gravity));

    // the track: every static body of the level, as one mesh (btBvhTriangleMeshShape)
    const triangles = keep(new Ammo.btTriangleMesh(true, false));
    const V = mesh.vertices;
    const I = mesh.indices;
    const [a, b, c] = this.v;
    for (let t = 0; t < mesh.count; t++) {
      const i = I[t * 3] * 3; const j = I[t * 3 + 1] * 3; const k = I[t * 3 + 2] * 3;
      a.setValue(V[i], V[i + 1], V[i + 2]);
      b.setValue(V[j], V[j + 1], V[j + 2]);
      c.setValue(V[k], V[k + 1], V[k + 2]);
      triangles.addTriangle(a, b, c, false);
    }
    const shape = keep(new Ammo.btBvhTriangleMeshShape(triangles, true, true));
    this.track = this.#body(0, shape, this.vector(0, 0, 0, 0), 'track');
    if (mesh.edges) this.#edgeContacts();
    this.cars = [];
    this.bodies = new Set();                  // other bodies (props, ragdolls), removed at the end
    this.constraints = new Set();
    this.stepHooks = new Set();               // (h) => void after each step (missiles move themselves)
    this.time = 0;
    this.alpha = 0;
  }

  /** The game's contact fix on the track (see onContactAdded): the track body asks for the callback. */
  #edgeContacts() {
    const { Ammo } = this;
    try {
      edgeCallback ??= Ammo.addFunction(onContactAdded, 'iiiiiiii');
    } catch (error) {
      console.warn('track contacts:', error);
      return;
    }
    this.track.setCollisionFlags(this.track.getCollisionFlags() | CF_CUSTOM_MATERIAL_CALLBACK);
    this.world.setContactAddedCallback(edgeCallback);
    this.trackPointer = Ammo.getPointer(this.track);
    this.edgeNormal = this.keep(new Ammo.btVector3(0, 0, 1));
    edgeWorld = this;
  }

  /** A contact point just made or refreshed with the track's triangle (0x140352c30): unless it lies
   * on one of the triangle's real edges, its normal becomes the triangle's face normal. */
  edgeContact(cpPointer, wrap0, index0, wrap1, index1) {
    const { Ammo, mesh } = this;
    const object = (pointer) => Ammo.getPointer(Ammo.wrapPointer(pointer, Ammo.btCollisionObjectWrapper).getCollisionObject());
    let tri; let sign;
    if (object(wrap1) === this.trackPointer) { tri = index1; sign = 1; }         // the track is B: its normal points at A
    else if (object(wrap0) === this.trackPointer) { tri = index0; sign = -1; }
    else return;
    if (!(tri >= 0 && tri < mesh.count)) return;
    const cp = Ammo.wrapPointer(cpPointer, Ammo.btManifoldPoint);
    const q = sign > 0 ? cp.getPositionWorldOnB() : cp.getPositionWorldOnA();   // the track sits at the origin
    const px = q.x(); const py = q.y(); const pz = q.z();
    const V = mesh.vertices; const I = mesh.indices;
    const a = I[tri * 3] * 3; const b = I[tri * 3 + 1] * 3; const c = I[tri * 3 + 2] * 3;
    const flags = mesh.edges[tri];
    if ((flags & 1) && edgeDistance(px, py, pz, V, a, b) < ON_EDGE) return;
    if ((flags & 2) && edgeDistance(px, py, pz, V, b, c) < ON_EDGE) return;
    if ((flags & 4) && edgeDistance(px, py, pz, V, c, a) < ON_EDGE) return;
    const n = mesh.normal(tri);
    this.edgeNormal.setValue(n[0] * sign, n[1] * sign, n[2] * sign);
    cp.set_m_normalWorldOnB(this.edgeNormal);
  }

  /** A scratch btVector3 (0 to 3) set to x, y, z. */
  vector(slot, x, y, z) {
    const v = this.v[slot];
    v.setValue(x, y, z);
    return v;
  }

  /** A rigid body (mass 0: static) in the world, in a collision group; friction 0.5 and no bounce,
   * Bullet's defaults as the game leaves them. */
  #body(mass, shape, inertia, group) {
    const { Ammo } = this;
    const transform = this.keep(new Ammo.btTransform());
    transform.setIdentity();
    const motion = this.keep(new Ammo.btDefaultMotionState(transform));
    const info = new Ammo.btRigidBodyConstructionInfo(mass, motion, shape, inertia);
    const body = this.keep(new Ammo.btRigidBody(info));
    Ammo.destroy(info);
    body.group = group;
    this.world.addRigidBody(body, GROUP[group], MASK[group]);
    return body;
  }

  /** Says what a body is, for its contacts: owner.contact(other owner or null, normal towards this
   * body, closing speed) is called for each of its contacts after every step. */
  own(body, owner) {
    this.owners.set(this.Ammo.getPointer(body), owner);
  }

  /** Another body (a prop or a ragdoll's part): shape and inertia are the caller's Ammo objects,
   * kept until the race ends; `remove` takes it out early. */
  addBody(mass, shape, inertia, group) {
    const body = this.#body(mass, shape, inertia, group);
    this.bodies.add(body);
    return body;
  }

  removeBody(body) {
    if (!this.bodies.delete(body)) return;
    this.owners.delete(this.Ammo.getPointer(body));
    this.world.removeRigidBody(body);
  }

  /** Moves a body to another collision group (a car becoming a ghost and back). */
  setGroup(body, group) {
    if (body.group === group) return;
    this.world.removeRigidBody(body);
    body.group = group;
    this.world.addRigidBody(body, GROUP[group], MASK[group]);
  }

  addConstraint(constraint, linkedCollide = false) {
    this.world.addConstraint(constraint, !linkedCollide);
    constraint.linkedCollide = linkedCollide;
    this.constraints.add(constraint);
  }

  /** Takes a body or joint of this world out of it for a while (a ragdoll not in use), or puts it
   * back; it stays the race's either way. */
  park(thing, parked) {
    if (!!thing.parked === parked) return;
    thing.parked = parked;
    if (this.bodies.has(thing)) {
      if (parked) this.world.removeRigidBody(thing);
      else this.world.addRigidBody(thing, GROUP[thing.group], MASK[thing.group]);
    } else if (parked) this.world.removeConstraint(thing);
    else this.world.addConstraint(thing, !thing.linkedCollide);
  }

  removeConstraint(constraint) {
    if (!this.constraints.delete(constraint)) return;
    this.world.removeConstraint(constraint);
  }

  /** A car out of the race (online: its player left): its body out of the world. */
  removeCar(car) {
    const i = this.cars.indexOf(car);
    if (i < 0) return;
    this.cars.splice(i, 1);
    this.world.removeRigidBody(car.body);
    this.owners.delete(this.Ammo.getPointer(car.body));
  }

  /** A car's body: a box (half extents) with the car's own inertia. */
  addCar(car, halfExtents, mass, inertia) {
    const { Ammo } = this;
    const shape = this.keep(new Ammo.btBoxShape(this.vector(0, ...halfExtents)));
    const body = this.#body(mass, shape, this.vector(1, ...inertia), 'car');
    body.setActivationState(4);                // DISABLE_DEACTIVATION, as the game sets its cars
    // fast crashes into thin walls: Bullet's swept-sphere check keeps the box out of them
    body.setCcdMotionThreshold(0.3);
    body.setCcdSweptSphereRadius(Math.min(...halfExtents) * 0.8);
    this.cars.push(car);
    this.own(body, car);
    return body;
  }

  /** Moves the world on by a frame's time: as many fixed steps as fit (at most maxSubSteps),
   * each one with the cars' forces. `alpha` is how far the picture is into the next step. */
  step(dt) {
    this.time += dt;
    let steps = 0;
    if (this.time > this.fixedStep) {
      steps = Math.floor(this.time / this.fixedStep);
      this.time -= steps * this.fixedStep;
    }
    steps = Math.min(steps, this.maxSubSteps);
    for (let i = 0; i < steps; i++) {
      for (const car of this.cars) car.beforeStep(this.fixedStep);
      this.world.stepSimulation(this.fixedStep, 0);
      for (const car of this.cars) car.afterStep();
      this.#contacts();
      for (const hook of this.stepHooks) hook(this.fixedStep);
    }
    this.alpha = this.time / this.fixedStep;
    return steps;
  }

  /** The contacts Bullet found this step (the game's contact callbacks): each owner that listens
   * hears of the other body, the normal pointing at itself and how fast the two close along it. */
  #contacts() {
    const { Ammo, dispatcher } = this;
    const count = dispatcher.getNumManifolds();
    for (let i = 0; i < count; i++) {
      const m = dispatcher.getManifoldByIndexInternal(i);
      const points = m.getNumContacts();
      if (!points) continue;
      const a = this.owners.get(Ammo.getPointer(m.getBody0())) ?? null;
      const b = this.owners.get(Ammo.getPointer(m.getBody1())) ?? null;
      if (!a?.contact && !b?.contact) continue;
      for (let j = 0; j < points; j++) {
        const point = m.getContactPoint(j);
        if (point.getDistance() > 0.05) continue;
        const nb = point.get_m_normalWorldOnB();             // from B towards A
        const n = [nb.x(), nb.y(), nb.z()];
        const va = a?.V ?? ZERO; const vb = b?.V ?? ZERO;
        const closing = (vb[0] - va[0]) * n[0] + (vb[1] - va[1]) * n[1] + (vb[2] - va[2]) * n[2];
        a?.contact?.(b, n, closing);
        b?.contact?.(a, [-n[0], -n[1], -n[2]], closing);
      }
    }
  }

  /** The nearest hit of the track along a ray: { t, surface, grip, normal } or null. */
  raycast(ox, oy, oz, dx, dy, dz, length, frontOnly = false) {
    const hit = this.mesh.raycast(ox, oy, oz, dx, dy, dz, length, frontOnly);
    if (hit) hit.grip = this.grip[hit.surface] ?? 0;
    return hit;
  }

  dispose() {
    const { Ammo } = this;
    if (edgeWorld === this) {
      edgeWorld = null;
      this.world.setContactAddedCallback(0);
    }
    for (const c of this.constraints) if (!c.parked) this.world.removeConstraint(c);
    for (const b of this.bodies) if (!b.parked) this.world.removeRigidBody(b);
    this.constraints.clear();
    this.bodies.clear();
    for (const car of this.cars) this.world.removeRigidBody(car.body);
    this.world.removeRigidBody(this.track);
    for (const o of this.objects.reverse()) Ammo.destroy(o);
    this.objects = [];
    this.cars = [];
  }
}

/** Distance from a point to the segment between vertices a and b of V (flat xyz, offsets) (0x14024e120). */
function edgeDistance(px, py, pz, V, a, b) {
  const ex = V[b] - V[a]; const ey = V[b + 1] - V[a + 1]; const ez = V[b + 2] - V[a + 2];
  const l2 = ex * ex + ey * ey + ez * ez;
  let t = l2 > 0 ? ((px - V[a]) * ex + (py - V[a + 1]) * ey + (pz - V[a + 2]) * ez) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(V[a] + ex * t - px, V[a + 1] + ey * t - py, V[a + 2] + ez * t - pz);
}
