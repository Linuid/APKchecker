// The things the power-ups put into the race besides particle effects, drawn as the game draws
// them: its models (a spring, a crate, a beach ball, the freeze ray's ice cube), the pieces a
// crate or an ice cube breaks into, and marks on the ground (an oil slick, the Earth Strike's
// cracks). Positions are in the game's axes (X right, Y forward, Z up); the scene's are (-x, z, y).
// - Pieces (VuBreakableModelInstance, 0x1402b5850 / 0x1402b6170): each part of the broken model
//   flies off on its own, from where it sat, with a random speed in the hit's frame (sideways,
//   along the hit, up) plus the hit's velocity, a random spin and damping; they fall and pass
//   through everything, opaque for FadeDelay seconds, then fading over FadeTime.
// - An ice cube is stretched to fill the car's Freeze Effect Aabb.
// - An oil slick is the ground's triangles under it, textured from its middle (Size across).
// - A track (VuTireTrackManager): a ribbon on the ground, Width wide, fading over FadeTime.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { setOpacity } from '../vu-material.js';

const GRAVITY = 9.806;              // the pieces' own (VuBreakableModelInstance 0x1402b5580's default), not the world's

export class Props {
  constructor(race) {
    this.race = race;
    this.scene = race.track.scene;
    this.pieces = new Set();
    this.tracks = new Set();
    this.textures = new Map();
  }

  /** A copy of an effect's model (powerups.json models), with materials of its own; a promise. */
  async model(asset) {
    const file = this.race.rules.models?.[asset];
    if (!file) return null;
    const template = await this.race.models.model(file);
    const root = SkeletonUtils.clone(template.root);
    root.traverse((node) => {
      if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map((m) => m.clone()) : node.material.clone();
    });
    return { root, clips: template.clips };
  }

  /** A model placed at a matrix (game axes) in the scene, once loaded. Returns a handle:
   * { object (a group, there at once), remove(), opacity(a) }. */
  place(asset, matrix) {
    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    setSceneMatrix(group, matrix);
    this.scene.add(group);
    const handle = {
      object: group,
      model: null,
      removed: false,
      remove: () => {
        handle.removed = true;
        group.removeFromParent();
      },
      opacity: (a) => group.traverse((n) => { if (n.isMesh) for (const m of [n.material].flat()) if (m.uniforms?.uOpacity) setOpacity(m, a); }),
    };
    this.model(asset).then((model) => {
      if (!model || handle.removed) return;
      handle.model = model;
      group.add(model.root);
      handle.onLoad?.(model);
    });
    return handle;
  }

  /** The freeze ray's ice cube round a car: stretched from its own size to the car's Freeze Effect
   * Aabb, in the car's frame. */
  iceCube(racer, asset) {
    const box = racer.physics.spec.freezeAabb;
    const group = new THREE.Group();
    racer.root.add(group);
    const handle = { remove: () => { handle.removed = true; group.removeFromParent(); } };
    this.model(asset).then((model) => {
      if (!model || handle.removed) return;
      const bounds = new THREE.Box3().setFromObject(model.root);
      const size = bounds.getSize(new THREE.Vector3());
      const centre = bounds.getCenter(new THREE.Vector3());
      // the Aabb in the scene's axes: x = -X, y = Z, z = Y
      const want = new THREE.Vector3(box.max[0] - box.min[0], box.max[2] - box.min[2], box.max[1] - box.min[1]);
      const middle = new THREE.Vector3(-(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2, (box.min[1] + box.max[1]) / 2);
      model.root.scale.set(want.x / (size.x || 1), want.y / (size.y || 1), want.z / (size.z || 1));
      model.root.position.copy(middle).sub(centre.multiply(model.root.scale));
      group.add(model.root);
    });
    return handle;
  }

  /** A broken model's pieces thrown about from `matrix` (game axes): hitVel the hit's velocity,
   * data the breakable's values (MinLinVel, MaxLinVel, MinAngVel, MaxAngVel, Min/MaxVelDamping,
   * FadeDelay, FadeTime). */
  breakApart(asset, matrix, hitVel, data) {
    const frame = basis(hitVel, [0, 0, 1]);
    this.model(asset).then((model) => {
      if (!model) return;
      const parts = [];
      model.root.traverse((n) => { if (n.isMesh) parts.push(n); });
      const place = new THREE.Matrix4().fromArray(toScene(matrix));
      const rotation = new THREE.Quaternion().setFromRotationMatrix(place);
      const lerp = (a, b, t) => a + (b - a) * t;
      for (const mesh of parts) {
        mesh.geometry.computeBoundingBox();
        const centre = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
        mesh.geometry = mesh.geometry.clone().translate(-centre.x, -centre.y, -centre.z);
        const piece = new THREE.Group();
        piece.userData.noShadow = true;          // pieces cast no shadow (race/shadows.js)
        piece.add(mesh);
        mesh.position.set(0, 0, 0);
        piece.position.copy(centre).applyMatrix4(place);
        piece.quaternion.copy(rotation);
        this.scene.add(piece);
        const r = () => Math.random();
        const min = data.MinLinVel ?? {}; const max = data.MaxLinVel ?? {};
        const lv = [lerp(min.X ?? 0, max.X ?? 0, r()), lerp(min.Y ?? 0, max.Y ?? 0, r()), lerp(min.Z ?? 0, max.Z ?? 0, r())];
        const v = [0, 1, 2].map((i) => frame.X[i] * lv[0] + frame.Y[i] * lv[1] + frame.Z[i] * lv[2] + hitVel[i]);
        const amin = data.MinAngVel ?? {}; const amax = data.MaxAngVel ?? {};
        const w = ['X', 'Y', 'Z'].map((a) => lerp(amin[a] ?? 0, amax[a] ?? 0, r()) * (Math.PI / 180));
        this.pieces.add({
          piece, mesh,
          v: [-v[0], v[2], v[1]],                                  // scene axes
          w: new THREE.Vector3(-w[0], w[2], w[1]).applyQuaternion(rotation),
          damping: lerp(data.MinVelDamping ?? 0, data.MaxVelDamping ?? 0, r()),
          gravity: data.Gravity ?? GRAVITY,
          time: (data.FadeDelay ?? 0) + (data.FadeTime ?? 0),
          fadeTime: data.FadeTime ?? 0,
        });
      }
    });
  }

  /** The ice's shatter when a freeze ends (VuShatterEntity): its broken model at the car, the
   * pieces thrown from the car's own velocity. */
  shatter(racer, data) {
    const car = racer.physics;
    const matrix = carMatrixOf(racer);
    this.breakApart(data.Model, matrix, [...car.V], data);
  }

  /** An oil slick's decal: the ground triangles within its reach, textured from its middle. */
  decal(texture, centre, frame, size, lift) {
    const mesh = this.race.world.mesh;
    const R = Math.hypot(size[0] / 2, size[1] / 2);
    const positions = [];
    const uvs = [];
    mesh.query([centre[0] - R, centre[1] - R, centre[2] - 2 * R], [centre[0] + R, centre[1] + R, centre[2] + 2 * R], (tri) => {
      const corners = mesh.corners(tri);
      const n = mesh.normal(tri);
      if (n[2] < 0.5) return;                       // the ground, not walls
      for (const v of corners) {
        const dx = v[0] - centre[0]; const dy = v[1] - centre[1];
        uvs.push(((frame.X[0] * dx + frame.X[1] * dy) / (size[0] / 2)) * 0.5 + 0.5,
          ((frame.Y[0] * dx + frame.Y[1] * dy) / (size[1] / 2)) * 0.5 + 0.5);
        positions.push(-v[0], v[2] + lift, v[1]);
      }
    });
    if (!positions.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    const material = new THREE.MeshBasicMaterial({
      map: this.#texture(texture), transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const object = new THREE.Mesh(geometry, material);
    this.scene.add(object);
    return { remove: () => { object.removeFromParent(); geometry.dispose(); material.dispose(); } };
  }

  /** A track on the ground (VuTireTrackManager): add(point, normal, velocity) each frame, add(null)
   * where it leaves the ground; end() when nothing more comes. Laid and drawn by the race's tyre
   * tracks (tire-marks.js: the game's rules, its type found by the texture) when it has them. */
  track({ texture, width, scaleV, fadeTime }) {
    const marks = this.race.wheelFx?.marks;
    if (marks) return marks.ribbon({ texture, width, scaleV, fadeTime });
    const t = { points: [], width, scaleV, fadeTime, ended: false, mesh: null };
    const material = new THREE.MeshBasicMaterial({
      map: this.#texture(texture), transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    material.map.wrapT = THREE.RepeatWrapping;
    t.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    t.mesh.frustumCulled = false;
    this.scene.add(t.mesh);
    this.tracks.add(t);
    let along = 0;
    return {
      add: (point, normal, velocity) => {
        if (!point) { t.points.push(null); return; }
        const last = t.points[t.points.length - 1];
        if (last) along += Math.hypot(point[0] - last.p[0], point[1] - last.p[1], point[2] - last.p[2]);
        // across: level with the ground, square to the way it goes
        const side = normalize(cross(velocity, normal));
        const lift = 0.05;
        t.points.push({ p: [point[0] + normal[0] * lift, point[1] + normal[1] * lift, point[2] + normal[2] * lift], side, v: along / scaleV, age: 0 });
      },
      end: () => { t.ended = true; },
    };
  }

  #texture(path) {
    if (!this.textures.has(path)) {
      const texture = new THREE.TextureLoader().load(`assets/${path}`);
      texture.colorSpace = THREE.NoColorSpace;
      this.textures.set(path, texture);
    }
    return this.textures.get(path);
  }

  /** Each frame: pieces flying and fading, tracks fading. */
  update(dt) {
    for (const p of this.pieces) {
      p.time -= dt;
      if (p.time < 0) {
        p.piece.removeFromParent();
        this.pieces.delete(p);
        continue;
      }
      p.piece.position.x += p.v[0] * dt;
      p.piece.position.y += p.v[1] * dt - 0.5 * p.gravity * dt * dt;
      p.piece.position.z += p.v[2] * dt;
      p.v[1] -= p.gravity * dt;
      const keep = 1 - Math.min(1, dt * p.damping);
      for (let i = 0; i < 3; i++) p.v[i] *= keep;
      const angle = p.w.length() * dt;
      if (angle > 0) p.piece.quaternion.premultiply(TMP_Q.setFromAxisAngle(TMP_V.copy(p.w).normalize(), angle));
      const alpha = p.fadeTime > 0 ? Math.min(1, p.time / p.fadeTime) : 1;
      for (const m of [p.mesh.material].flat()) if (m.uniforms?.uOpacity) setOpacity(m, alpha);
    }
    for (const t of this.tracks) {
      for (const point of t.points) if (point) point.age += dt;
      while (t.points.length && (!t.points[0] || t.points[0].age > t.fadeTime)) t.points.shift();
      if (t.ended && !t.points.length) {
        t.mesh.removeFromParent();
        t.mesh.geometry.dispose();
        this.tracks.delete(t);
        continue;
      }
      buildRibbon(t);
    }
  }

  dispose() {
    for (const p of this.pieces) p.piece.removeFromParent();
    this.pieces.clear();
    for (const t of this.tracks) t.mesh.removeFromParent();
    this.tracks.clear();
  }
}

/** A track's points as a strip: two corners each (the middle +- side x width/2), faded by age. */
function buildRibbon(t) {
  const positions = []; const uvs = []; const colors = []; const index = [];
  let run = 0;
  for (let i = 0; i < t.points.length; i++) {
    const p = t.points[i];
    if (!p) { run = 0; continue; }
    const h = t.width / 2;
    const alpha = Math.max(0, 1 - p.age / t.fadeTime);
    for (const k of [1, -1]) {
      const x = p.p[0] + p.side[0] * h * k; const y = p.p[1] + p.side[1] * h * k; const z = p.p[2] + p.side[2] * h * k;
      positions.push(-x, z, y);
      uvs.push(k > 0 ? 1 : 0, p.v);
      colors.push(1, 1, 1, alpha);
    }
    const base = positions.length / 3 - 2;
    if (run > 0) index.push(base - 2, base - 1, base, base - 1, base + 1, base);
    run++;
  }
  const g = t.mesh.geometry;
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(index);
}

/** A matrix in the game's axes as the scene's: rows and columns swapped and signed. */
export function toScene(m) {
  const s = [-1, 1, 1]; const map = [0, 2, 1];
  const out = new Array(16).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 4 + r] = s[r] * s[c] * m[map[c] * 4 + map[r]];
  out[12] = -m[12]; out[13] = m[14]; out[14] = m[13]; out[15] = 1;
  return out;
}

function setSceneMatrix(object, matrix) {
  object.matrix.fromArray(toScene(matrix));
  object.matrixWorldNeedsUpdate = true;
}

function carMatrixOf(racer) {
  const pose = racer.physics.pose(1, { p: [0, 0, 0], q: [0, 0, 0, 1] });
  const [x, y, z, w] = pose.q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    pose.p[0], pose.p[1], pose.p[2], 1,
  ];
}

/** Axes from a forward and an up: X = f x u, Y = f, Z = X x f (0x14024eae0). */
export function basis(f, u) {
  const X = cross(f, u);
  const Z = cross(X, f);
  const lx = Math.hypot(...X); const lf = Math.hypot(...f); const lz = Math.hypot(...Z);
  if (lx < 1e-9 || lf < 1e-9 || lz < 1e-9) return { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
  return { X: X.map((v) => v / lx), Y: f.map((v) => v / lf), Z: Z.map((v) => v / lz) };
}

function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

const TMP_Q = new THREE.Quaternion();
const TMP_V = new THREE.Vector3();
