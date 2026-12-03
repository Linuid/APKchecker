// The cars and drivers of ui/garage.json, loaded with the game's materials (vu-material.js) and
// lit by one light and sky (sky uniforms): the car select has its set (the front end's), the race
// its own (the track's). Each model loads once; the race takes copies, each with paint of its own.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { isPaint, setPaint, vuMaterial } from './vu-material.js';

export class GarageModels {
  constructor(garage, sky) {
    this.garage = garage;
    this.sky = sky;
    this.loader = new GLTFLoader();
    this.models = new Map();         // file -> Promise of { root, paints, materials, clips }
    this.decals = new Map();         // decal name -> Promise of its texture (null if it didn't load)
    this.decalTextures = new Map();  // decal name -> texture, once loaded
  }

  /** A model as loaded (one of each): { root, paints, materials, clips }. */
  model(file) {
    if (!this.models.has(file)) {
      this.models.set(file, this.loader.loadAsync(`assets/${file}`).then((gltf) => {
        const root = new THREE.Group();
        root.name = file;
        root.add(...gltf.scene.children);
        const converted = new Map();
        root.traverse((node) => {
          if (!node.isMesh) return;
          if (node.isSkinnedMesh) node.frustumCulled = false;   // the pose reaches past its resting shape
          const swap = (m) => {
            if (!converted.has(m)) converted.set(m, vuMaterial(m, this.sky) ?? m);
            return converted.get(m);
          };
          node.material = Array.isArray(node.material) ? node.material.map(swap) : swap(node.material);
        });
        const materials = [...converted.values()].filter((m) => m.isShaderMaterial);
        return { root, paints: materials.filter(isPaint), materials, clips: gltf.animations };
      }));
    }
    return this.models.get(file);
  }

  /** A copy of a model (e.g. two racers in the same car): its own paint materials and, for a
   * driver, its own animation mixer playing its idle clip (Driving_Idle; the others, e.g. the
   * dance a power-up makes it do, are there to play instead). */
  async copy(file) {
    const model = await this.model(file);
    const root = SkeletonUtils.clone(model.root);
    const paints = [];
    root.traverse((node) => {
      if (!node.isMesh) return;
      const own = (m) => {
        if (!m.isShaderMaterial || !isPaint(m)) return m;
        const copy = m.clone();
        for (const key of Object.keys(this.sky)) copy.uniforms[key] = this.sky[key];   // one light and sky for all
        paints.push(copy);
        return copy;
      };
      node.material = Array.isArray(node.material) ? node.material.map(own) : own(node.material);
    });
    let mixer = null;
    let idle = null;
    if (model.clips.length) {
      mixer = new THREE.AnimationMixer(root);
      idle = mixer.clipAction(model.clips.find((c) => c.name === 'Driving_Idle') ?? model.clips[0]).play();
    }
    return { root, paints, mixer, idle, clips: model.clips };
  }

  /** Paints these paint materials with a garage.json paint (loading its decal first). */
  async paint(materials, paint) {
    const decal = await this.decal(paint.decal);
    for (const m of materials) setPaint(m, paint, decal);
  }

  /** A decal texture, loaded once. */
  decal(name) {
    if (!this.decals.has(name)) {
      const file = this.garage.decals[name];
      this.decals.set(name, !file ? Promise.resolve(null) : new THREE.TextureLoader().loadAsync(`assets/${file}`).then((texture) => {
        texture.colorSpace = THREE.NoColorSpace;
        texture.flipY = false;                           // the models' texture coordinates are glTF's
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.anisotropy = 4;
        this.decalTextures.set(name, texture);
        return texture;
      }, (error) => {
        console.warn(error);
        return null;
      }));
    }
    return this.decals.get(name);
  }
}

/** A point or direction in the game's axes (X right, Y forward, Z up) in the scene's (glTF) axes. */
export function gameToScene([x, y, z], out = new THREE.Vector3()) {
  return out.set(-x, z, y);
}
