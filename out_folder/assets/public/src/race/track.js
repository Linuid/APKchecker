// A race track (tracks/<id>.glb and .json, made from the game's level by 9_web_assets.py): the
// scenery lit as the game lights it (level-look.js), its sea (water.js), its fog, the props the
// game animates (the starting line's banner, flags, animals, rocking boats: AnimatedProps below),
// and what the race needs: the starting grid, the racing line (racing-line.js) and the intro.
// Drawn in the scene's axes (the json's game-space data is turned round here); the physics keeps
// to the game's (tracks/<id>.col, physics/).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { gameToScene } from '../garage-models.js';
import { hasAncestor, sceneryLights, sceneryMaterials, slide } from '../level-look.js';
import { REFLECTED, Water } from '../water.js';
import { RacingLine } from './racing-line.js';

// The speeds the AI drives the racing line at (ai-driver.js), for the game's cars at 1000 HP:
// metres a second, and metres a second squared for the grip in bends and for braking.
export const DRIVING = { topSpeed: 60, grip: 30, braking: 15 };

export class Track {
  /** Loads a track; onProgress gets 0..1 while its model downloads. */
  static async load(id, onProgress = () => {}) {
    const response = await fetch(`assets/tracks/${id}.json`);
    if (!response.ok) throw new Error(`tracks/${id}.json: ${response.status}`);
    const info = await response.json();
    const [gltf, water, props] = await Promise.all([
      new GLTFLoader().loadAsync(`assets/tracks/${id}.glb`, (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      }),
      info.water?.surfaces?.length ? Water.load(info.water).catch((error) => console.warn(error)) : null,
      AnimatedProps.load(info.animated).catch((error) => console.warn(error)),
    ]);
    return new Track(id, info, gltf, water, props);
  }

  constructor(id, info, gltf, water, props) {
    this.id = id;
    this.info = info;
    this.laps = info.laps ?? 2;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(...info.fog.color);
    this.scene.fog = new THREE.Fog(new THREE.Color(...info.fog.color), info.fog.start, info.fog.end);
    this.scene.add(...sceneryLights(info.lights, REFLECTED));
    // its matrices are brought up to date once a frame (update(), before the sea's mirror), not
    // again by each picture drawn of it (the mirror, the race's)
    this.scene.matrixWorldAutoUpdate = false;
    this.slides = [];
    const root = gltf.scene;
    root.getObjectByName('Water')?.removeFromParent();   // the export's flat stand-ins: water.js draws the sea
    // the lighthouse's beams and other glows the game adds in (glow.js draws the lens flare and coronas)
    const material = sceneryMaterials(info.scrollingMaterials ?? {}, this.slides, info.glow?.additive ?? [], info.lights.sunDirection);
    this.material = material;         // for what else draws the level's models (race/breakables.js)
    // what only the shadow maps draw (race/shadows.js): the placements the game doesn't draw
    // ('Draw' off: extras.castOnly) and the Shadowcaster parts of drawn models
    const castOnly = new Set(info.shadows?.castOnly ?? []);
    root.traverse((node) => {
      if (node.userData.reflect) node.traverse((part) => part.layers.enable(REFLECTED));
      if (node.userData.castOnly) node.traverse((part) => { part.userData.vuCastOnly = true; });
      if (!node.isMesh) return;
      const inSky = hasAncestor(node, 'Sky');
      const baked = !!node.geometry?.attributes.color_1;         // the level's baked lighting (level-look.js)
      node.material = Array.isArray(node.material) ? node.material.map((m) => material(m, inSky, baked)) : material(node.material, inSky, baked);
      if ([node.material].flat().some((m) => castOnly.has(m.name))) node.userData.vuCastOnly = true;
      if (node.userData.vuCastOnly) node.visible = false;
    });
    this.scene.add(root);
    this.root = root;                 // the level's still models (race/shadows.js casts them)
    this.skies = skyDomes(root, info.glow?.sky ?? []);
    this.water = water ?? null;
    if (this.water) this.scene.add(this.water.group);
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of gltf.animations) this.mixer.clipAction(clip).play();
    this.props = props ? new AnimatedProps(info.animated, props, this.scene, this.mixer, material) : null;

    this.line = new RacingLine(info.path, DRIVING);
    this.grid = info.grid.map((place) => ({ position: gameToScene(place.position), forward: gameToScene(place.forward) }));
    this.intro = info.intro.map((shot) => ({
      ...shot,
      keys: shot.keys.map((k) => ({ t: k.t, position: gameToScene(k.position), look: gameToScene(k.look), up: gameToScene(k.up) })),
    }));
  }

  setWater(options) {
    this.water?.setOptions(options);
  }

  /** The race enters its pre-game (the countdown starts after the intro): what the game's
   * OnPreGameEnter starts, e.g. the starting line's banner rising again on its balloons. The
   * particle effects it also starts are in info.animated.preGameEffects. */
  preGame() {
    this.props?.enter('preGame');
  }

  /** How deep a point (game axes) is under the water: metres below the surface of a water
   * rectangle over it, within that water's depth (VuWaterSurfaceEntity Max Wave Depth, 5 m
   * unless set, so tracks built far below a sea, like Aquarius, stay dry); 0 when it isn't. */
  underwater(x, y, z) {
    let deepest = 0;
    for (const w of this.info.water?.surfaces ?? []) {
      const a = THREE.MathUtils.degToRad(w.angle ?? 0);
      const dx = x - w.center[0];
      const dy = y - w.center[1];
      const u = dx * Math.cos(a) + dy * Math.sin(a);
      const v = -dx * Math.sin(a) + dy * Math.cos(a);
      const below = w.center[2] - z;
      if (Math.abs(u) <= w.size[0] / 2 && Math.abs(v) <= w.size[1] / 2 && below > 0 && below <= (w.depth ?? 5)) {
        deepest = Math.max(deepest, below);
      }
    }
    return deepest;
  }

  update(renderer, camera, time, dt) {
    this.props?.update(dt);
    this.mixer.update(dt);
    slide(this.slides, time);
    for (const s of this.skies) followCamera(s, camera);   // before the sea's mirror sees it
    this.scene.updateMatrixWorld();
    this.water?.update(renderer, this.scene, camera, time);
  }
}

// The sky dome: the game draws it on the camera (VuSkyBoxEntity's draw 0x140227c70: at the eye,
// Height Offset (ctor 0x140227490, 0 unless set) above it, turned as the entity, whatever the
// entity's own position), so its painted sun stays where the lens flare is. The export scales it
// up to surround the track (the scale only has to keep it past the fog and within the camera's far
// plane: the view's directions to it don't change); here it follows the camera every frame, with
// its height offset scaled alike.
function skyDomes(root, info) {
  const out = [];
  for (const node of root.getObjectByName('Sky')?.children ?? []) {
    node.updateMatrixWorld(true);
    const inverse = node.matrixWorld.clone().invert();
    const v = new THREE.Vector3();
    let reach = 0;                                    // the dome's farthest point, in its own units
    node.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const m = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) reach = Math.max(reach, v.fromBufferAttribute(p, i).applyMatrix4(m).length());
    });
    const sky = info.find((s) => s.model === node.name);
    out.push({ node, scale: node.scale.x, reach, height: sky?.heightOffset ?? 0 });
  }
  return out;
}

function followCamera(s, camera) {
  const k = s.reach > 0 ? Math.min(s.scale, (0.95 * camera.far) / s.reach) : s.scale;
  s.node.scale.setScalar(k);
  s.node.position.set(camera.position.x, camera.position.y + k * s.height, camera.position.z);
}

// The props the game animates by script (tracks/<id>.json `animated`, from 9_web_assets.py): a
// VuPlayAnimationEntity plays a clip on an animated prop when the race loads ('init', after its
// delay), when the pre-game starts ('preGame') or when the prop's last clip ended ('animDone');
// a clip starts `start` seconds in and runs at `timeFactor`; looping clips wrap after `period`
// (frames / 30 s: the game blends the last frame back into the first), the others stop on their
// last frame. With the game's Blend Time of 0 a new clip replaces the old one. A VuAttachEntity
// hangs a model on a bone of an animated prop, mostly an invisible AnimationDummy whose bone the
// clip moves: the starting line's balloons and banner rise with it and bob, boats rock on it.
// Skinned props that play the same clips at the same times (the 45 prayer flags of Everest) share
// one skeleton, so the mixer poses it once: each copy is a SkinnedMesh bound to it in detached
// mode, at identity, drawn at its own place.
const IDENTITY = new THREE.Matrix4();

class AnimatedProps {
  /** Loads the models the props use (tracks/props/*.glb): { file: gltf }, or null without props. */
  static async load(animated) {
    const files = [...new Set((animated?.props ?? []).map((p) => p.file))];
    if (!files.length) return null;
    const loader = new GLTFLoader();
    const loaded = await Promise.all(files.map((file) => loader.loadAsync(`assets/${file}`).catch((error) => {
      console.warn(`animated props: ${file}`, error);
      return null;
    })));
    return Object.fromEntries(files.map((file, i) => [file, loaded[i]]));
  }

  constructor(animated, files, scene, mixer, material) {
    this.mixer = mixer;
    this.drivers = [];              // what the mixer animates: { root, file, plays, action, fired, shows }
    this.pending = [];              // delayed plays: { wait, driver, play }
    this.clips = new Map();         // file + clip + loop -> AnimationClip
    this.group = new THREE.Group();
    this.group.name = 'AnimatedProps';
    scene.add(this.group);
    for (const gltf of Object.values(files)) {
      gltf?.scene.traverse((node) => {
        if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map((m) => material(m, false)) : material(node.material, false);
      });
    }
    const props = animated.props;
    const parents = new Set(props.filter((p) => p.attach).map((p) => p.attach.to));
    const bones = [];               // a prop's bones, for the props attached to them
    const shared = new Map();       // file + plays -> { driver, parts }
    props.forEach((prop, i) => {
      const gltf = files[prop.file];
      const parent = prop.attach ? bones[prop.attach.to]?.[prop.attach.bone] : this.group;
      if (!gltf || !parent) return;
      const place = new THREE.Group();
      place.name = prop.name;
      place.matrixAutoUpdate = false;
      place.matrix.fromArray(prop.matrix);
      parent.add(place);
      const skinned = [];
      gltf.scene.traverse((node) => { if (node.isSkinnedMesh) skinned.push(node); });
      if (!skinned.length) {                                  // a still model
        place.add(gltf.scene.clone());
      } else if (parents.has(i) || !prop.plays?.length) {     // its own rig: something hangs on its bones
        const rig = SkeletonUtils.clone(gltf.scene);
        place.add(rig);
        const mesh = rig.getObjectByProperty('isSkinnedMesh', true);
        bones[i] = mesh.skeleton.bones;
        rig.traverse((node) => { if (node.isMesh) node.visible = !prop.hidden; });
        this.#driver(rig, prop, gltf, i);
      } else {                                                // a copy of a shared pose
        const key = `${prop.file}|${JSON.stringify(prop.plays)}`;
        if (!shared.has(key)) shared.set(key, this.#sharedPose(gltf, prop, i));
        for (const part of shared.get(key).parts) {
          const mesh = new THREE.SkinnedMesh(part.geometry, part.material);
          mesh.name = part.name;
          mesh.bindMode = THREE.DetachedBindMode;
          mesh.bind(part.skeleton, IDENTITY);
          mesh.boundingSphere = part.sphere;
          place.add(mesh);
        }
      }
      if (prop.hidden && prop.showOn) {                       // drawn once its parent's clip starts
        place.visible = false;
        this.drivers.find((d) => d.index === prop.attach.to)?.shows.push(place);
      }
    });
    mixer.addEventListener('finished', (event) => {
      const driver = this.drivers.find((d) => d.action === event.action);
      if (driver) this.#start(driver, 'animDone');
    });
    this.enter('init');
  }

  /** Starts what the game starts on an event ('init', 'preGame') on every prop. */
  enter(on) {
    for (const driver of this.drivers) this.#start(driver, on);
  }

  update(dt) {
    if (!this.pending.length) return;
    for (const p of this.pending) p.wait -= dt;
    const due = this.pending.filter((p) => p.wait <= 0);
    this.pending = this.pending.filter((p) => p.wait > 0);
    for (const { driver, play } of due) this.#play(driver, play);
  }

  /** What plays a prop's clips: the root the mixer animates, the file's clips, its plays. */
  #driver(root, prop, gltf, index) {
    const driver = { root, index, file: prop.file, clips: gltf.animations, plays: prop.plays ?? [], action: null, fired: new Set(), shows: [] };
    this.drivers.push(driver);
    return driver;
  }

  /** One skeleton for all the props of a file that play the same clips at the same times: the
   * rig's bones (kept out of sight in the props' group, at the origin) and its skinned parts. */
  #sharedPose(gltf, prop, index) {
    const rig = SkeletonUtils.clone(gltf.scene);
    const parts = [];
    rig.traverse((node) => {
      if (!node.isSkinnedMesh) return;
      const geometry = node.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const sphere = geometry.boundingSphere.clone();
      sphere.radius = sphere.radius * 1.5 + 1;                // room for the flapping
      parts.push({ name: node.name, geometry, material: node.material, skeleton: node.skeleton, sphere });
    });
    for (const part of parts) rig.getObjectByName(part.name)?.removeFromParent();
    this.group.add(rig);
    this.#driver(rig, prop, gltf, index);
    return { parts };
  }

  #start(driver, on) {
    driver.plays.forEach((play, i) => {
      if (play.on !== on) return;
      if (play.oneShot && driver.fired.has(i)) return;        // a One Shot play fires once
      driver.fired.add(i);
      if (play.delay > 0) this.pending.push({ wait: play.delay, driver, play });
      else this.#play(driver, play);
    });
  }

  #play(driver, play) {
    const clip = this.#clip(driver, play);
    if (!clip) return;
    driver.action?.stop();                                    // Blend Time 0: the new clip replaces it
    const action = this.mixer.clipAction(clip, driver.root);
    action.reset();
    action.setLoop(play.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = true;                          // the game holds a clip's last frame
    action.timeScale = play.timeFactor;
    action.time = play.loop ? play.start % clip.duration : Math.min(play.start, clip.duration);
    action.play();
    driver.action = action;
    for (const place of driver.shows) place.visible = true;   // its OnAnimStart shows them
  }

  /** The file's clip; a looping one gets its first keys again at the game's loop period, so it
   * blends from its last frame back into its first as the game does. */
  #clip(driver, play) {
    const key = `${driver.file}|${play.clip}|${play.loop}`;
    if (!this.clips.has(key)) {
      const base = driver.clips.find((c) => c.name === play.clip) ?? null;
      let clip = base;
      if (base && play.loop && play.period > base.duration + 1e-4) {
        clip = base.clone();
        clip.tracks = clip.tracks.map((track) => {
          const n = track.times.length;
          if (n < 2) return track;
          const size = track.getValueSize();
          const times = new Float32Array(n + 1);
          times.set(track.times);
          times[n] = play.period;
          const values = new track.values.constructor(track.values.length + size);
          values.set(track.values);
          values.set(track.values.subarray(0, size), n * size);
          return new track.constructor(track.name, times, values);
        });
        clip.duration = play.period;
      }
      this.clips.set(key, clip);
    }
    return this.clips.get(key);
  }
}
