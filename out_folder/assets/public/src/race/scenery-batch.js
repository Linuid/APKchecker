// The level's still scenery in few draw calls (for speed: the picture stays the same).
//
// A track's .glb is hundreds of placements of the game's models (VillageA: 1066 nodes, 1324 parts),
// each part a three.js Mesh: every frame three.js tests, sorts and draws each one by one, and
// recomputes its matrices, which on a phone costs more than the drawing itself. None of them move
// (the level's moving things are elsewhere: props, breakables, level-dynamics.js), so once the
// race has loaded (after shadows.js has taken the still casters it needs from them) the visible
// parts are merged, in world space, per material and per CELL x CELL metres square of ground (so
// what is behind the camera still isn't drawn), each merged mesh drawn with the part's own
// material: one draw call per material and square instead of one per part. Kept as they are:
// the sky dome (it follows the camera), see-through parts (drawn back to front one by one) and
// anything unusual (several materials, morphs, a draw range).
//
// The game's own culling (Vu3dDrawStaticModelComponent, 0x1402c4960 -> 0x1402c4ad0): a model
// whose component has a Draw Distance (the track's extras.drawDistance: 150-500 m: clothes lines,
// string lights, torches, far zones and mountains) isn't drawn when its box centre is that far or
// further from the eye. Here such placements are merged per material, square and distance, and a
// merged mesh is drawn while any of its placements is within its distance: never less than the
// game draws (two placements of one square may go out of sight a little later than the game's).
// The game also leaves out parts smaller than 2% of their distance (GfxComposer Rejection Scale
// 0.02 x the component's modifier, 0x14027ff50) and draws LOD models further away; neither is
// done here (the web draws them all, as before: nothing pops in or out), and the export has no
// LOD models.
import * as THREE from 'three';

const CELL = 1000;                    // metres: the merged meshes' squares of ground

export class SceneryBatches {
  /** Merges the track's still parts (call once, after the shadows have been built). */
  constructor(track) {
    this.track = track;
    this.limited = [];               // merged meshes with a Draw Distance: { mesh, centres (xyz...), d2 }
    this.stats = { parts: 0, merged: 0, meshes: 0, kept: 0, vertices: 0 };
    const root = track.root;
    if (!root) return;
    root.updateMatrixWorld(true);
    const sky = root.getObjectByName('Sky');
    const groups = new Map();        // key -> { material, sample (a source mesh), parts: [mesh], limit }
    const castOnly = [];
    const centres = new Map();       // a placement with a Draw Distance -> its box centre (world)
    const v = new THREE.Vector3();
    root.traverse((node) => {
      if (!node.isMesh || (sky && isUnder(node, sky))) return;
      if (node.userData.vuCastOnly) {          // only the shadow maps drew it, and they have their copy
        castOnly.push(node);
        return;
      }
      if (!showing(node, root) || !mergeable(node)) return;
      const g = node.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      v.copy(g.boundingSphere.center).applyMatrix4(node.matrixWorld);
      const cell = `${Math.floor(v.x / CELL)},${Math.floor(v.z / CELL)}`;
      const limit = drawDistance(node, root);
      const key = [node.material.uuid, node.layers.mask, node.castShadow, node.receiveShadow, node.frustumCulled,
        signature(g), cell, limit ? limit.distance : ''].join('|');
      let group = groups.get(key);
      if (!group) groups.set(key, group = { material: node.material, sample: node, parts: [], limit: limit ? { distance: limit.distance, placements: new Set() } : null });
      group.parts.push(node);
      if (limit) {
        group.limit.placements.add(limit.placement);
        if (!centres.has(limit.placement)) centres.set(limit.placement, new THREE.Box3().setFromObject(limit.placement).getCenter(new THREE.Vector3()));
      }
    });
    for (const node of castOnly) node.removeFromParent();
    const out = new THREE.Group();
    out.name = 'Scenery';
    for (const group of groups.values()) {
      this.stats.parts += group.parts.length;
      if (group.parts.length === 1 && !group.limit) continue;   // nothing to gain: it stays where it is
      const mesh = merge(group);
      if (!mesh) continue;
      out.add(mesh);
      for (const part of group.parts) part.removeFromParent();
      this.stats.merged += group.parts.length;
      this.stats.meshes++;
      this.stats.vertices += mesh.geometry.attributes.position.count;
      if (group.limit) {
        const list = [];
        for (const placement of group.limit.placements) list.push(...centres.get(placement).toArray());
        this.limited.push({ mesh, centres: Float64Array.from(list), d2: group.limit.distance * group.limit.distance });
      }
    }
    prune(root, sky);
    root.add(out);
    // still from here on: no matrix is recomputed each frame (the sky dome's are: it follows the camera)
    root.updateMatrixWorld(true);
    root.traverse((node) => {
      if (sky && (node === sky || isUnder(node, sky))) return;
      node.matrixAutoUpdate = false;
      if (node !== root && node !== sky) node.matrixWorldAutoUpdate = false;
    });
    root.matrixWorldAutoUpdate = false;   // (its children are still visited: the sky's update)
    let kept = 0;
    root.traverse((node) => { if (node.isMesh && node.parent !== out && !(sky && isUnder(node, sky))) kept++; });
    this.stats.kept = kept;
  }

  /** Each frame, before the pictures: the Draw Distances for this eye (scene axes). */
  update(camera) {
    if (!this.limited.length) return;
    const e = camera.matrixWorld.elements;
    const x = e[12], y = e[13], z = e[14];
    for (const l of this.limited) {
      const c = l.centres;
      let near = false;
      for (let i = 0; i < c.length && !near; i += 3) {
        const dx = c[i] - x, dy = c[i + 1] - y, dz = c[i + 2] - z;
        near = dx * dx + dy * dy + dz * dz < l.d2;
      }
      l.mesh.visible = near;
    }
  }
}

/** Whether a part can go into a merged mesh. */
function mergeable(node) {
  if (node.isSkinnedMesh || node.isInstancedMesh || node.isBatchedMesh || node.isLOD) return false;
  const m = node.material;
  if (!m || Array.isArray(m) || m.transparent || node.renderOrder !== 0) return false;
  if (node.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const g = node.geometry;
  const pos = g?.attributes.position;
  if (!pos || !(attributeArray(pos) instanceof Float32Array) || pos.itemSize !== 3) return false;
  const normal = g.attributes.normal;
  if (normal && (!(attributeArray(normal) instanceof Float32Array) || normal.itemSize !== 3)) return false;
  // (the export's tangents are left out: the scenery's materials have no normal maps to use them)
  if ((g.attributes.tangent && m.normalMap) || Object.keys(g.morphAttributes).length || g.groups.length > 0) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  return true;
}

/** The attributes a part has, so only alike ones are merged. */
function signature(g) {
  return attributeNames(g).sort().map((name) => {
    const a = g.attributes[name];
    return `${name}:${a.itemSize}:${attributeArray(a).constructor.name}:${a.normalized}`;
  }).join(',') + (g.index ? '' : ':flat');
}

/** The placement's Draw Distance (its own node's or a parent's, extras.drawDistance) and that
 * placement node, or null. */
function drawDistance(node, root) {
  for (let n = node; n && n !== root; n = n.parent) {
    const d = n.userData?.drawDistance;
    if (typeof d === 'number' && d > 0 && d < 1e8) return { distance: d, placement: n };
  }
  return null;
}

/** The parts of a group as one mesh in world space, the first part's material and settings. */
function merge(group) {
  const { parts, sample } = group;
  let vertices = 0;
  let indices = 0;
  for (const p of parts) {
    vertices += p.geometry.attributes.position.count;
    indices += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count;
  }
  const geometry = new THREE.BufferGeometry();
  const names = attributeNames(sample.geometry);
  const outs = {};
  for (const name of names) {
    const a = sample.geometry.attributes[name];
    const Typed = attributeArray(a).constructor;
    outs[name] = new Typed(vertices * a.itemSize);
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  const normalMatrix = new THREE.Matrix3();
  const v = new THREE.Vector3();
  let base = 0;
  let at = 0;
  for (const p of parts) {
    const g = p.geometry;
    const count = g.attributes.position.count;
    const M = p.matrixWorld;
    normalMatrix.getNormalMatrix(M);
    for (const name of names) {
      const a = g.attributes[name];
      const out = outs[name];
      const size = a.itemSize;
      if (name === 'position') {
        for (let i = 0; i < count; i++) {
          v.fromBufferAttribute(a, i).applyMatrix4(M);
          out[(base + i) * 3] = v.x; out[(base + i) * 3 + 1] = v.y; out[(base + i) * 3 + 2] = v.z;
        }
      } else if (name === 'normal') {
        for (let i = 0; i < count; i++) {
          v.fromBufferAttribute(a, i).applyMatrix3(normalMatrix).normalize();
          out[(base + i) * 3] = v.x; out[(base + i) * 3 + 1] = v.y; out[(base + i) * 3 + 2] = v.z;
        }
      } else {
        copyRaw(a, out, base * size, count);
      }
    }
    const flip = M.determinant() < 0;            // mirrored: its faces turn round
    const src = g.index;
    const n = src ? src.count : count;
    for (let i = 0; i < n; i += 3) {
      const a = src ? src.getX(i) : i;
      const b = src ? src.getX(i + 1) : i + 1;
      const c = src ? src.getX(i + 2) : i + 2;
      index[at + i] = base + a;
      index[at + i + 1] = base + (flip ? c : b);
      index[at + i + 2] = base + (flip ? b : c);
    }
    at += n;
    base += count;
  }
  for (const name of names) {
    const a = sample.geometry.attributes[name];
    geometry.setAttribute(name, new THREE.BufferAttribute(outs[name], a.itemSize, a.normalized));
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, group.material);
  mesh.name = `scenery:${group.material.name}`;
  mesh.layers.mask = sample.layers.mask;
  mesh.castShadow = sample.castShadow;
  mesh.receiveShadow = sample.receiveShadow;
  mesh.frustumCulled = sample.frustumCulled;
  mesh.userData.scenery = parts.length;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  return mesh;
}

/** The attributes a merged mesh keeps (not the tangents: no normal map uses them). */
function attributeNames(g) {
  return Object.keys(g.attributes).filter((name) => name !== 'tangent');
}

/** An attribute's typed array (an interleaved one's: its buffer's). */
function attributeArray(a) {
  return a.isInterleavedBufferAttribute ? a.data.array : a.array;
}

/** An attribute's stored values (not converted: normalized integers stay as they are) into out. */
function copyRaw(a, out, offset, count) {
  const size = a.itemSize;
  if (a.isInterleavedBufferAttribute) {
    const src = a.data.array;
    const stride = a.data.stride;
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[offset + i * size + k] = src[i * stride + a.offset + k];
  } else if (a.array.length === count * size) {
    out.set(a.array, offset);
  } else {
    for (let i = 0; i < count * size; i++) out[offset + i] = a.array[i];
  }
}

/** Whether the node and every parent up to root are visible. */
function showing(node, root) {
  for (let n = node; n && n !== root; n = n.parent) if (!n.visible) return false;
  return true;
}

function isUnder(node, ancestor) {
  for (let n = node.parent; n; n = n.parent) if (n === ancestor) return true;
  return false;
}

/** Removes the groups left empty (not the sky's). */
function prune(root, sky) {
  const empty = (node) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      if (child === sky) continue;
      if (empty(child)) child.removeFromParent();
    }
    return !node.isMesh && node.children.length === 0 && !node.isLight && !node.isCamera;
  };
  for (let i = root.children.length - 1; i >= 0; i--) {
    const child = root.children[i];
    if (child !== sky && empty(child)) child.removeFromParent();
  }
}
