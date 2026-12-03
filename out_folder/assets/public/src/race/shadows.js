// The shadows, drawn the way the game draws them (VuPurpleGfxComposer, VuShadow, the car's shadow
// component; the full notes with the exe's addresses are in the spec, specs3/shadows.md):
//
// 1. Sun shadows (Gfx/ShaderLOD 0 only): cascaded shadow maps. Four depth maps of size x size,
//    size = floor32(sqrt(screen pixels) * DisplayScale * ShadowDetail); cascade i is a box
//    ShadowSplits[i] (3, 15, 75, 375 m) wide, centred ShadowSplits[i] / 2 ahead of the camera,
//    seen straight down the sun's rays from a light eye `far` metres before the camera, its
//    projection snapped to whole texels. The casters are drawn back faces only (the game culls
//    front faces instead of biasing): every draw component with Shadow on (the level's still
//    models and its shadow-only meshes, the props, breakables, moving level props, power-up
//    models, cars, drivers). A still model's part goes into cascade i only when its bounding
//    radius is at least 4 of that cascade's texels, and none when too small to see (radius /
//    distance from the camera under GfxComposer Rejection Scale 0.02 times its draw component's
//    Rejection Scale Modifier) or past its Draw Distance; animated models go into every cascade.
//    A receiver picks the smallest cascade holding it and takes one hardware-filtered (2x2 PCF)
//    comparison; outside the cascades (and at ShaderLOD 1, 2) it takes the level's baked shadow
//    (COLOR1.a, level-look.js). The shadow removes only the sun's front light:
//    light = ambient + baked.rgb + front * max(-N.L, 0) * shadow + back * ...
// 2. Blob shadows (every car, every ShaderLOD): Car/BlobShadow, a soft black square (Pfx/
//    Shadow_Square, alpha 0.6) under the car, 1.5 times its box, laid straight down on the
//    up-facing ground below; fading out as the ground drops 3 m away and from 25 to 50 m from
//    the camera.
// 3. Drop shadow (ShaderLOD 1 and 2, the local player's car only, Effects/CarDropShadows): the
//    car's silhouette seen from the sun (256 x 256), laid on the ground facing the sun behind it,
//    black at alpha 0.5, fading out as the ground gets 5 m away along the rays and from 25 to
//    50 m from the camera.
// The receivers are the track's lit materials (level-look.js), the cars' and drivers'
// (vu-material.js, sun shadows only) and the sea (water.js: its light term); their shaders get
// the game's shadow term added when the race starts (onBeforeCompile). The casters: the level's
// still models merged once per race into a few batches whose vertex shader applies the game's
// rules per part (#statics); what moves is drawn by stand-ins sharing its geometry, bones and
// instance matrices, with the rules per instance (#dynamics); each car is one skinned mesh (#car).
import * as THREE from 'three';
import * as gfx from '../graphics.js';

const SPLITS = [3, 15, 75, 375];     // ConstantDB ShadowSplits Default (composer +0x5c..+0x68)
const REJECTION = 0.02;              // GfxComposer/Rejection Scale (composer +0x2c, 0x3ca3d70a)
const MAX_SIZE = 2048;               // a cascade's texels at most (web: the atlas stays within 4096)
const MIN_SIZE = 64;
const BLOB = { alpha: 0.6, scale: 1.5, near: 25, far: 50, drop: 3 };            // Car/BlobShadow, VuBlobShadow (0x14028f170)
const DROP = { alpha: 0.5, near: 25, far: 50, reach: 5, size: 256 };            // VuDropShadow (0x1402ab260)
const MAX_BLOBS = 10;
const CASCADE_LAYERS = [1, 2, 3, 4];
const NO_DISTANCE = 1e9;             // a Draw Distance of FLT_MAX (the default: none)
const STATIC_CELL = 100;             // metres: the still casters' batches are cut into squares this big
const RESCAN_FRAMES = 20;            // how often the scene is searched for new moving casters
// the level's groups the game draws no shadow for (VuSkyBoxEntity, VuFoliageEntity, water, lava
// surfaces have no drawShadow)
const NO_CAST_GROUPS = new Set(['Sky', 'Foliage', 'Water', 'Lava']);

// Pfx/Shadow_Square's red channel is (to 1/255 on average) a product of one profile along each
// side: half of it, edge to middle, in 0..255 (the other half mirrors it).
const SQUARE = [0, 0, 1, 2, 4, 6, 9, 12, 16, 20, 25, 30, 39, 47, 55, 64, 74, 86, 97, 109, 124, 136, 149,
  162, 171, 181, 192, 202, 210, 217, 225, 233, 235, 239, 242, 248, 248, 250, 252, 253, 254, 254, 254];

// The game's materials without a shadow-receiving shader (their compiled VuMaterialAssets have
// no gShadowMap0): glass, lava, waterfalls, glows, the sky, power-up effects, a few props and
// animals. Compared as lower-case letters and digits, a name's end ("_skinned" dropped).
const NO_RECEIVE = ['Ads/Portrait', 'Building/Glass', 'Car/Headlight', 'Headlight_Glow', 'Character/Alien_Helmet',
  'CharacterAbility/Tiki_Mask', 'NPC/Brachio', 'NPC/Butterfly', 'NPC/Dactyl', 'NPC/Fish', 'Natural/LavaFire',
  'Natural/LavaFlow', 'Natural/WaterfallFront', 'Natural/Waterfall_Under', 'Natural/Waterfall_wide', 'Pfx/Beam',
  'Pfx/EngineFlame', 'Pfx/Forcefield', 'Pfx/Forcefield_Rim', 'Pfx/Lightning', 'Pfx/Neon', 'Pfx/OilSlick',
  'Pfx/PulseFlash_Neon', 'Pfx/Shadow_round', 'Plant/AlienCactus', 'Plant/LeavesA', 'Powerup/BasicShield',
  'Powerup/Bubble', 'Powerup/Electron', 'Powerup/Firework', 'Powerup/NitroCar', 'Powerup/PoliceChase',
  'Powerup/Scattershot', 'Powerup/Tornado_Ring', 'Powerup/Toughness_B', 'Powerup/Toughness_Horn', 'Prop/Arcade',
  'Prop/Egg', 'Prop/Flag_Skinned', 'Prop/Glass', 'Prop/Glass_Water', 'Prop/Jukebox', 'Prop/Machinery_A', 'Prop/Map',
  'Prop/MonkeyStatue_Gold', 'Prop/Posters', 'Prop/TurnSign_Alien', 'Underwater', 'Water', 'Glass'].map(key);

function key(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/skinned$/, '');
}

function receives(name) {
  const k = key(name);
  if (!k || k.startsWith('sprite') || k.startsWith('skybox') || k.startsWith('ui')) return false;
  return !NO_RECEIVE.some((n) => k === n || k.endsWith(n));
}

export class Shadows {
  /** Called once the race has loaded (its track, racers and models). */
  constructor(race) {
    this.race = race;
    this.renderer = race.renderer;
    this.enabled = true;            // for testing: bbr.race.shadows.enabled = false turns them all off
    this.size = 0;
    this.stats = { mode: 0, size: 0, draws: [0, 0, 0, 0], blobs: 0, drop: false, ms: 0, receivers: {} };
    const info = race.track.info;
    const sun = new THREE.Vector3(...info.lights.sunDirection).normalize();   // the way the light travels (scene axes)
    this.sunScene = sun;
    this.sunGame = [-sun.x, sun.z, sun.y];
    this.far = info.fog?.farPlane ?? race.camera.far;                          // the camera's far plane (camera +0x180)
    const basis = lightBasis(this.sunGame);
    this.basis = basis;

    this.uniforms = {
      uVuShadowMap: { value: null },
      uVuShadowMatrix: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
      uVuShadowInfo: { value: new THREE.Vector4(0, 0, 1, 0) },   // mode (1 sun, 2 drop), uv clamp lo/hi
      uVuSunToward: { value: sun.clone().negate() },
      uVuDrop: { value: new THREE.Vector4() },                   // alpha, window along the rays lo/hi
      uVuBlobTex: { value: squareTexture() },
      uVuBlob: { value: Array.from({ length: MAX_BLOBS * 3 }, () => new THREE.Vector4()) },
      uVuBlobCount: { value: 0 },
    };

    // the depth maps: four cascades in a 2 x 2 atlas, and the drop shadow's
    this.target = null;
    this.dropTarget = depthTarget(DROP.size, DROP.size);
    this.cameras = SPLITS.map((_, i) => {
      const c = new THREE.OrthographicCamera();
      c.matrixAutoUpdate = false;
      c.matrixWorldAutoUpdate = false;
      c.layers.set(CASCADE_LAYERS[i]);
      return c;
    });
    this.dropCamera = new THREE.OrthographicCamera();
    this.dropCamera.matrixAutoUpdate = false;
    this.dropCamera.matrixWorldAutoUpdate = false;
    this.dropCamera.layers.set(5);
    this.texel4 = [0, 0, 0, 0];

    // the casters: one per car, its car's and driver's meshes in one skinned mesh drawn depth only
    this.casterScene = new THREE.Scene();
    this.casterScene.matrixWorldAutoUpdate = false;
    this.depthBack = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide });
    this.depthDouble = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.cars = race.racers.map((racer) => this.#car(racer));
    // the scenery's: the rules' values (the camera, the cascade's 4 texels, the rejection scale)
    this.casterUniforms = {
      uVuEye: { value: new THREE.Vector3() },
      uVuTexel4: { value: 0 },
      uVuReject: { value: REJECTION },
    };
    this.noCast = new Set(info.shadows?.noCast ?? []);        // materials whose flag +0x5e is off
    this.statics = this.#statics(race.track);
    this.dynamics = new Map();        // a moving mesh -> its stand-in { proxy, materials }
    this.moving = null;               // the still meshes that move, there from the start: one caster (#mergeMoving)
    this.scanAge = RESCAN_FRAMES;
    this.sceneCount = -1;

    // the receivers
    this.patched = new WeakSet();
    this.seen = new WeakSet();
    this.#scan(race.track.scene);
    for (const promise of race.models?.models?.values() ?? []) {
      Promise.resolve(promise).then((model) => { for (const m of model?.materials ?? []) this.#patch(m); }).catch(() => {});
    }
    this.frustum = new THREE.Frustum();
    this.frusta = this.cameras.map(() => new THREE.Frustum());
  }

  /** Each frame, before the race's picture: the maps, the blobs, the drop shadow, the uniforms. */
  update(camera) {
    const t0 = performance.now();
    this.#scanNew();
    const u = this.uniforms;
    const stats = this.stats;
    stats.blobs = 0;
    stats.drop = false;
    stats.draws = [0, 0, 0, 0];
    u.uVuBlobCount.value = 0;
    u.uVuShadowInfo.value.x = 0;
    if (!this.enabled) {
      stats.mode = 0;
      stats.ms = performance.now() - t0;
      return;
    }
    camera.updateMatrixWorld();
    for (const car of this.cars) car.racer.root.updateMatrixWorld(true);
    const lod = gfx.get('shaderLod') ?? 0;
    const eye = camera.getWorldPosition(TMP_EYE);
    this.casterUniforms.uVuEye.value.copy(eye);
    const t1 = performance.now();
    this.#blobs(camera, eye);
    const t2 = performance.now();
    let td = t2;
    if (lod === 0) {
      this.#dynamics();
      td = performance.now();
      this.#cascades(camera, eye);
      stats.mode = 1;
    } else {
      if (this.target) {                         // no cascades below ShaderLOD 0: their memory back
        this.target.depthTexture?.dispose();
        this.target.dispose();
        this.target = null;
        this.size = 0;
      }
      stats.mode = this.#drop(eye) ? 2 : 0;
    }
    const t3 = performance.now();
    stats.ms = t3 - t0;
    stats.parts = { matrices: t1 - t0, blobs: t2 - t1, moving: td - t2, maps: t3 - td };
  }

  /** After the race's picture: no shadows for what else draws the scene (the sea's mirror). */
  done() {
    this.uniforms.uVuShadowInfo.value.x = 0;
    this.uniforms.uVuBlobCount.value = 0;
  }

  dispose() {
    this.target?.dispose();
    this.target?.depthTexture?.dispose();
    this.dropTarget.dispose();
    this.dropTarget.depthTexture?.dispose();
    this.uniforms.uVuBlobTex.value.dispose();
    this.depthBack.dispose();
    this.depthDouble.dispose();
    for (const car of this.cars) {
      car.caster?.geometry.dispose();
      car.caster?.skeleton.dispose();
    }
    for (const batch of this.statics) {
      batch.geometry.dispose();
      batch.material.dispose();
    }
    for (const entry of this.dynamics.values()) this.#dropProxy(entry);
    this.dynamics.clear();
    if (this.moving?.caster) {
      this.moving.caster.geometry.dispose();
      this.moving.caster.skeleton.dispose();
      for (const m of this.moving.caster.material) m.dispose();
    }
    this.casterScene.clear();
  }

  // ---- the sun's cascades (0x1402dce50) ---------------------------------------------------------

  #cascades(camera, eye) {
    const size = this.#mapSize();
    if (!this.target || this.size !== size) {
      this.target?.dispose();
      this.target?.depthTexture?.dispose();
      this.target = depthTarget(2 * size, 2 * size);
      this.size = size;
    }
    this.stats.size = size;
    const u = this.uniforms;
    const e = camera.matrixWorld.elements;
    const eyeG = [-eye.x, eye.z, eye.y];
    const fwdG = normal3([e[8], -e[10], -e[9]]);          // the camera's -Z, in game axes
    const { r, up, d } = this.basis;
    // the light's eye: `far` metres before the camera's plane across the rays, on the line through
    // the origin along them
    const k = this.far - dot(d, eyeG);
    const lightEye = [-d[0] * k, -d[1] * k, -d[2] * k];
    const view = lightView(this.basis, lightEye, TMP_VIEW);
    const pad = 1 / size;
    SPLITS.forEach((split, i) => {
      const half = split * 0.5;
      const c = [eyeG[0] + fwdG[0] * half, eyeG[1] + fwdG[1] * half, eyeG[2] + fwdG[2] * half];
      const rel = [c[0] - lightEye[0], c[1] - lightEye[1], c[2] - lightEye[2]];
      const lx = dot(r, rel);
      const ly = dot(up, rel);
      const ld = dot(d, rel);
      const h = half + pad;
      const box = [lx - h, ly - h, 0, lx + h, ly + h, ld + h];
      const proj = snappedOrtho(box, size, TMP_PROJ);
      this.texel4[i] = ((box[3] - box[0]) * 4) / size;
      const cam = this.cameras[i];
      setCamera(cam, view, proj);
      u.uVuShadowMatrix.value[i].multiplyMatrices(bias(size, TMP_BIAS), TMP_M.multiplyMatrices(proj, view));
    });
    const casters = this.#layers(eye);
    this.#dynamicLayers(eye, this.frusta);
    // draw: the whole atlas cleared, each cascade in its quarter (none with nothing to cast)
    const renderer = this.renderer;
    const before = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const target = this.target;
    target.scissorTest = false;
    target.viewport.set(0, 0, 2 * size, 2 * size);
    renderer.setRenderTarget(target);
    renderer.clear(false, true, false);
    target.scissorTest = true;
    const always = this.statics.length > 0 || this.dynamics.size > 0;
    for (let i = 0; i < 4; i++) {
      if (!casters[i] && !always) continue;
      const x = (i % 2) * size;
      const y = Math.floor(i / 2) * size;
      target.viewport.set(x, y, size, size);
      target.scissor.set(x, y, size, size);
      renderer.setRenderTarget(target);
      this.casterUniforms.uVuTexel4.value = this.texel4[i];   // uploaded again for each render
      this.#staticRanges(i);
      renderer.render(this.casterScene, this.cameras[i]);
      this.stats.draws[i] = renderer.info.render.calls;
    }
    target.scissorTest = false;
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    u.uVuShadowMap.value = target.depthTexture;
    const texel = 0.5 / size;
    u.uVuShadowInfo.value.set(1, texel, 1 - texel, 0);
  }

  /** A cascade's texels: the game's size (0x140178270) for this canvas, whole 32s. */
  #mapSize() {
    const buffer = this.renderer.getDrawingBufferSize(TMP_SIZE);
    const detail = gfx.get('shadowDetail') ?? 0.7071;
    let size = Math.floor((Math.sqrt(buffer.x * buffer.y) * detail + 0.5) / 32) * 32;
    size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));
    return size;
  }

  /** Which cascades each car's caster goes into, and how many casters each cascade's box holds.
   * The game decides per car part (0x140280050: not when smaller than Rejection Scale 0.02 of
   * the distance to the camera; 0x140280100: into cascade i only with a bounding radius of at
   * least 4 of its texels; animated models, the drivers, into all four); here a car and its
   * driver are one caster (one draw), so the whole car is rejected or not, and goes into every
   * cascade its box reaches (a car is always bigger than 4 texels of the widest cascade). */
  #layers(eye) {
    const frusta = this.cameras.map((c, i) => this.frusta[i].setFromProjectionMatrix(TMP_M.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)));
    const count = [0, 0, 0, 0];
    for (const car of this.cars) {
      const caster = car.caster;
      if (!caster) continue;
      caster.visible = this.#showCaster(car);
      if (!caster.visible) continue;
      const sphere = this.#casterSphere(car);
      let mask = 0;
      const d2 = sphere.center.distanceToSquared(eye);
      const r = car.box?.radius ?? sphere.radius;
      if ((r * r) / Math.max(d2, 1e-6) >= REJECTION * REJECTION) {
        for (let i = 0; i < 4; i++) if (r >= this.texel4[i]) mask |= 1 << CASCADE_LAYERS[i];
      }
      caster.layers.mask = mask;
      for (let i = 0; i < 4; i++) {
        if ((mask & (1 << CASCADE_LAYERS[i])) && (!caster.frustumCulled || frusta[i].intersectsSphere(sphere))) count[i]++;
      }
    }
    return count;
  }

  /** Whether a car casts at all now (not blinking out, not a see-through ghost: 0x140028590
   * skips a car drawn below half opacity), each part showing as its source does. */
  #showCaster(car) {
    const racer = car.racer;
    if (!racer.root.visible || racer.gone || opacityOf(car) < 0.5) return false;
    const skeleton = car.caster.skeleton;
    const bones = skeleton.bones;
    for (const slot of car.slots) {
      const on = showing(slot.owner, racer.root);
      for (let i = slot.start; i < slot.end; i++) bones[i] = on ? car.sources[i] : HIDDEN;
    }
    skeleton.pose();
    return true;
  }

  /** The caster's bounding sphere in the world (the car's at rest, the driver's poses allowed
   * for; a thrown driver's anywhere: not culled). */
  #casterSphere(car) {
    const caster = car.caster;
    const sphere = caster.boundingSphere;
    sphere.center.copy(car.sphere.center).applyMatrix4(car.racer.root.matrixWorld);
    sphere.radius = car.sphere.radius;
    caster.frustumCulled = !car.racer.ragdolled;
    return sphere;
  }

  // ---- the blob shadows (VuBlobShadow 0x14028f460, drawn by 0x14028f7d0) ------------------------

  #blobs(camera, eye) {
    const u = this.uniforms;
    const out = u.uVuBlob.value;
    this.frustum.setFromProjectionMatrix(TMP_M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0;
    for (const car of this.cars) {
      if (n >= MAX_BLOBS || car.racer.gone || !car.box) continue;
      const m = car.racer.root.matrixWorld;
      const box = car.blobBox;
      const centre = TMP_C.copy(box.centre).applyMatrix4(m);
      const radius = box.radius;
      const camDist = centre.distanceTo(eye);
      if (camDist >= BLOB.far) continue;
      if (!this.frustum.intersectsSphere(TMP_SPHERE.set(centre, radius))) continue;
      // how far the ground is below: the game sweeps a sphere of the box's radius down 3 m past
      // it and fades by the first touch; here a ray straight down stands in for the sweep
      const hit = this.race.world.raycast(-centre.x, centre.z, centre.y, 0, 0, -1, radius + BLOB.drop + 0.5);
      const h = hit ? hit.t : Infinity;
      const ground = 1 - clamp01((h - radius) / BLOB.drop);
      const alpha = BLOB.alpha * ground * (1 - clamp01((camDist - BLOB.near) / (BLOB.far - BLOB.near)));
      if (alpha * 255 < 0.5) continue;
      // the texture lies along the car's two most level axes (game X, Y, Z = scene x, z, y)
      const axes = [TMP_A0.setFromMatrixColumn(m, 0), TMP_A1.setFromMatrixColumn(m, 2), TMP_A2.setFromMatrixColumn(m, 1)];
      const halves = [box.half.x, box.half.z, box.half.y];
      const flat = axes.map((a) => a.x * a.x + a.z * a.z);
      let ui;
      let vi;
      if (flat[1] <= flat[2]) {
        vi = 2;
        ui = flat[0] <= flat[1] ? 1 : 0;
      } else {
        vi = 1;
        ui = flat[0] <= flat[2] ? 2 : 0;
      }
      const U = axes[ui];
      const V = axes[vi];
      const hu = Math.max(halves[ui], 1e-3);
      const hv = Math.max(halves[vi], 1e-3);
      out[n * 3].set(centre.x, centre.y, centre.z, alpha);
      out[n * 3 + 1].set(U.x / hu, U.z / hu, V.x / hv, V.z / hv);
      out[n * 3 + 2].set(centre.y - radius - BLOB.drop, centre.y + 2 * radius, 0, 0);
      n++;
    }
    u.uVuBlobCount.value = n;
    this.stats.blobs = n;
  }

  // ---- the player's drop shadow (VuDropShadow 0x1402ab3c0, drawn by 0x1402ab8f0) ---------------

  #drop(eye) {
    const racer = this.race.player;
    const car = this.cars.find((c) => c.racer === racer);
    if (!car?.box || racer.gone || opacityOf(car) < 0.5) return false;
    const m = racer.root.matrixWorld;
    const centre = TMP_C.copy(car.box.centre).applyMatrix4(m);
    const radius = car.box.radius;
    const camDist = centre.distanceTo(eye);
    if (camDist >= DROP.far) return false;
    const d = this.sunScene;
    const hit = this.race.world.raycast(-centre.x, centre.z, centre.y, ...this.sunGame, DROP.reach);
    if (!hit) return false;
    const alpha = DROP.alpha * (1 - clamp01(hit.t / DROP.reach)) * (1 - clamp01((camDist - DROP.near) / (DROP.far - DROP.near)));
    if (alpha * 255 < 0.5) return false;
    // the silhouette: the car seen down the rays, in a box round its sphere (0x1402ac640)
    const { r, up } = this.basis;
    const eyeG = [-eye.x, eye.z, eye.y];
    const k = this.far - dot(this.basis.d, eyeG);
    const lightEye = [-this.basis.d[0] * k, -this.basis.d[1] * k, -this.basis.d[2] * k];
    const view = lightView(this.basis, lightEye, TMP_VIEW);
    const cG = [-centre.x, centre.z, centre.y];
    const rel = [cG[0] - lightEye[0], cG[1] - lightEye[1], cG[2] - lightEye[2]];
    const h = radius / DROP.size + radius;
    const lx = dot(r, rel);
    const ly = dot(up, rel);
    const ld = dot(this.basis.d, rel);
    const proj = ortho([lx - h, ly - h, ld - h, lx + h, ly + h, ld + h], TMP_PROJ);
    setCamera(this.dropCamera, view, proj);
    this.uniforms.uVuShadowMatrix.value[0].multiplyMatrices(bias(DROP.size, TMP_BIAS), TMP_M.multiplyMatrices(proj, view));
    for (const c of this.cars) {
      if (!c.caster) continue;
      c.caster.visible = c === car && this.#showCaster(c);
      c.caster.layers.mask = 1 << 5;
      c.caster.frustumCulled = false;
    }
    if (!car.caster?.visible) return false;
    const renderer = this.renderer;
    const before = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.dropTarget.scissorTest = false;
    renderer.setRenderTarget(this.dropTarget);
    renderer.clear(false, true, false);
    renderer.render(this.casterScene, this.dropCamera);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    const u = this.uniforms;
    u.uVuShadowMap.value = this.dropTarget.depthTexture;
    const texel = 0.5 / DROP.size;
    u.uVuShadowInfo.value.set(2, texel, 1 - texel, 0);
    // the ground the game gathers: within the sphere swept from the car 5 m down the rays
    const along = centre.dot(d);
    u.uVuDrop.value.set(alpha, along - radius, along + DROP.reach + radius, 0);
    this.stats.drop = true;
    return true;
  }

  // ---- the casters ----------------------------------------------------------------------------

  /** A racer's caster and boxes. The caster is one skinned mesh, drawn depth only, made of its
   * car's and driver's meshes (not see-through or glowing ones: a guess at the game's
   * per-material shadow flag, material +0x5e): each car part is a "bone" of its own (the part's
   * node, its world matrix as it is), the driver's skin keeps its own bones. One draw a cascade
   * (two with double-sided parts) instead of one per part. */
  #car(racer) {
    const root = racer.carRoot ?? racer.root;
    root.updateMatrixWorld(true);
    const bones = [];
    const inverses = [];
    const slots = [];                 // { owner (the mesh whose visibility counts), start, end } bone ranges
    const skeletons = new Map();      // a driver skeleton -> its first bone's slot
    const position = [];
    const skinIndex = [];
    const skinWeight = [];
    const index = [[], []];           // back faces only, both sides
    let opacityMesh = null;           // a mesh with the car's (vu-material) opacity
    const v = new THREE.Vector3();
    const merged = new Set();         // the meshes this caster draws (#dynamics leaves them alone)
    root.traverse((node) => {
      if (!node.isMesh || !node.geometry?.attributes.position) return;
      merged.add(node);
      const materials = [node.material].flat();
      if (materials.every((m) => !m || m.transparent || m.userData?.vu?.shader === 'unlit' || m.isMeshBasicMaterial)) return;
      if (!opacityMesh && materials.some((m) => m?.uniforms?.uOpacity)) opacityMesh = node;
      const side = materials.some((m) => m?.side === THREE.DoubleSide) ? 1 : 0;
      const g = node.geometry;
      const pos = g.attributes.position;
      const base = position.length / 3;
      if (node.isSkinnedMesh && g.attributes.skinIndex && g.attributes.skinWeight) {
        let first = skeletons.get(node.skeleton);
        if (first === undefined) {
          first = bones.length;
          skeletons.set(node.skeleton, first);
          node.skeleton.bones.forEach((b, i) => {
            bones.push(b);
            inverses.push(node.skeleton.boneInverses[i].clone());
          });
          slots.push({ owner: node, start: first, end: bones.length });
        }
        // an attached skin: world = sum of weight * bone world * bone inverse * bind matrix * p
        const si = g.attributes.skinIndex;
        const sw = g.attributes.skinWeight;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(node.bindMatrix);
          position.push(v.x, v.y, v.z);
          skinIndex.push(first + si.getX(i), first + si.getY(i), first + si.getZ(i), first + si.getW(i));
          skinWeight.push(sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i));
        }
      } else {
        const slot = bones.length;
        bones.push(node);
        inverses.push(new THREE.Matrix4());
        slots.push({ owner: node, start: slot, end: slot + 1 });
        for (let i = 0; i < pos.count; i++) {
          position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
          skinIndex.push(slot, 0, 0, 0);
          skinWeight.push(1, 0, 0, 0);
        }
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) index[side].push(base + g.index.getX(i));
      else for (let i = 0; i < pos.count; i++) index[side].push(base + i);
    });
    const box = carBox(racer, root, false);
    const blobBox = carBox(racer, root, true);
    if (!bones.length) return { racer, caster: null, box, blobBox, slots, sources: bones, opacityMesh, merged };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    geometry.setIndex([...index[0], ...index[1]]);
    geometry.addGroup(0, index[0].length, 0);
    geometry.addGroup(index[0].length, index[1].length, 1);
    const caster = new THREE.SkinnedMesh(geometry, [this.depthBack, this.depthDouble]);
    caster.name = `shadow:${racer.driver?.id ?? ''}`;
    caster.matrixAutoUpdate = false;
    caster.matrixWorldAutoUpdate = false;
    caster.bindMode = THREE.DetachedBindMode;
    const skeleton = new THREE.Skeleton([...bones], inverses);
    caster.bind(skeleton, new THREE.Matrix4());
    caster.boundingSphere = new THREE.Sphere();
    // posed once a frame (#showCaster): three.js would pose it again, and send its bones to the
    // GPU again, for each of the cascades' draws
    const pose = skeleton.update.bind(skeleton);
    skeleton.update = () => {};
    skeleton.pose = pose;
    this.casterScene.add(caster);
    // its sphere in the car's frame, round the parts at rest, with room for the driver's poses
    const all = new THREE.Box3();
    const inverse = new THREE.Matrix4().copy(racer.root.matrixWorld).invert();
    root.traverse((node) => {
      if (!node.isMesh || !node.geometry) return;
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      all.union(TMP_BOX.copy(node.geometry.boundingBox).applyMatrix4(TMP_M.multiplyMatrices(inverse, node.matrixWorld)));
    });
    const sphere = all.getBoundingSphere(new THREE.Sphere());
    sphere.radius += 0.5;
    return { racer, caster, box, blobBox, slots, sources: bones, opacityMesh, sphere, merged };
  }

  // ---- the level's still models (Vu3dDrawStaticModelComponent's drawShadow 0x1402c4a00) --------

  /** The track's still models merged once per race, in world space: per way of drawing (back
   * faces, both sides, alpha-tested per texture) and per STATIC_CELL square of ground (so a
   * cascade's box draws only the cells it reaches), the parts sorted biggest first (so a cascade
   * draws only the parts at least 4 of its texels big: a prefix, #staticRanges). Every vertex
   * carries its part's bounding sphere and its draw component's Rejection Scale Modifier and Draw
   * Distance, and the vertex shader applies the game's other rules (0x1402c4ad0, 0x140280050,
   * 0x140280100) for the camera: nothing past the Draw Distance, no part smaller than Rejection
   * Scale * modifier of its distance. (The game also tests each model node's sphere, a looser
   * test than its parts'; left out.) */
  #statics(track) {
    const root = track.root;
    if (!root) return [];
    root.updateMatrixWorld(true);
    const groups = new Map();         // side | texture | cell -> { side, map, parts: [] }
    const v = new THREE.Vector3();
    let meshes = 0;
    root.traverse((node) => {
      if (!node.isMesh || !node.geometry?.attributes.position) return;
      if (!node.userData.vuCastOnly && !showing(node, root)) return;
      const rules = placementRules(node, root);
      if (!rules) return;                                     // Shadow off, or a group that casts none
      const m = Array.isArray(node.material) ? node.material[0] : node.material;
      const castOnly = !!node.userData.vuCastOnly;
      if (!castOnly && !this.#castsMaterial(m)) return;
      const g = node.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const sphere = g.boundingSphere.clone().applyMatrix4(node.matrixWorld);   // the part's (0x140280100)
      const side = m.side === THREE.DoubleSide ? THREE.DoubleSide : m.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide;
      const alpha = !!m.map && (castOnly || m.alphaTest > 0 || m.transparent) && !!g.attributes.uv;
      const cell = `${Math.floor(sphere.center.x / STATIC_CELL)},${Math.floor(sphere.center.z / STATIC_CELL)}`;
      const key = `${side}|${alpha ? m.map.uuid : ''}|${cell}`;
      let group = groups.get(key);
      if (!group) groups.set(key, group = { side, map: alpha ? m.map : null, parts: [] });
      const pos = g.attributes.position;
      const position = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
        position[i * 3] = v.x; position[i * 3 + 1] = v.y; position[i * 3 + 2] = v.z;
      }
      const flip = node.matrixWorld.determinant() < 0;        // mirrored: the faces turn round
      const idx = g.index;
      const n = idx ? idx.count : pos.count;
      const index = new Uint32Array(n);
      for (let i = 0; i < n; i += 3) {
        const a = idx ? idx.getX(i) : i;
        const b = idx ? idx.getX(i + 1) : i + 1;
        const c = idx ? idx.getX(i + 2) : i + 2;
        index[i] = a; index[i + 1] = flip ? c : b; index[i + 2] = flip ? b : c;
      }
      group.parts.push({ position, uv: group.map ? g.attributes.uv : null, index, sphere, rules });
      meshes++;
    });
    const out = [];
    let vertices = 0;
    for (const group of groups.values()) {
      group.parts.sort((a, b) => b.sphere.radius - a.sphere.radius);   // biggest first
      const count = group.parts.reduce((s, p) => s + p.position.length / 3, 0);
      const indices = group.parts.reduce((s, p) => s + p.index.length, 0);
      const position = new Float32Array(count * 3);
      const part = new Float32Array(count * 4);
      const rule = new Float32Array(count * 2);
      const uv = group.map ? new Float32Array(count * 2) : null;
      const index = new Uint32Array(indices);
      const radii = new Float32Array(group.parts.length);    // each part's radius, and where its triangles end
      const ends = new Uint32Array(group.parts.length);
      let base = 0;
      let at = 0;
      group.parts.forEach((p, k) => {
        const nv = p.position.length / 3;
        position.set(p.position, base * 3);
        for (let i = 0; i < nv; i++) {
          const o = (base + i) * 4;
          part[o] = p.sphere.center.x; part[o + 1] = p.sphere.center.y; part[o + 2] = p.sphere.center.z; part[o + 3] = p.sphere.radius;
          rule[(base + i) * 2] = p.rules.rejection;
          rule[(base + i) * 2 + 1] = p.rules.drawDistance;
          if (uv) { uv[(base + i) * 2] = p.uv.getX(i); uv[(base + i) * 2 + 1] = p.uv.getY(i); }
        }
        for (let i = 0; i < p.index.length; i++) index[at + i] = base + p.index[i];
        at += p.index.length;
        radii[k] = p.sphere.radius;
        ends[k] = at;
        base += nv;
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('aVuPart', new THREE.BufferAttribute(part, 4));
      geometry.setAttribute('aVuRule', new THREE.BufferAttribute(rule, 2));
      if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      // its bounds: round its parts' spheres (a part may reach out of its cell)
      const box = new THREE.Box3();
      for (const p of group.parts) box.union(TMP_BOX.setFromCenterAndSize(p.sphere.center, v.setScalar(p.sphere.radius * 2)));
      geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const material = new THREE.ShaderMaterial({
        name: 'vu-static-caster',
        defines: group.map ? { VU_ALPHA: '' } : {},
        uniforms: { ...this.casterUniforms, map: { value: group.map }, uVuAlphaTest: { value: 0.5 } },   // Shadow/StaticAlphaTest: alpha < 0.5 discarded
        vertexShader: STATIC_CASTER_VERTEX,
        fragmentShader: STATIC_CASTER_FRAGMENT,
        side: group.side,
        colorWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'shadow:scenery';
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.layers.mask = CASCADE_BITS;
      mesh.userData.radii = radii;
      mesh.userData.ends = ends;
      this.casterScene.add(mesh);
      out.push(mesh);
      vertices += count;
    }
    this.stats.statics = { meshes, batches: out.length, vertices };
    return out;
  }

  /** Cascade i's share of each still batch: its parts at least 4 of the cascade's texels big
   * (0x140280100), the biggest first; none, no draw. */
  #staticRanges(i) {
    const min = this.texel4[i];
    for (const mesh of this.statics) {
      const { radii, ends } = mesh.userData;
      let lo = 0;
      let hi = radii.length;                                  // the first part smaller than min
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (radii[mid] >= min) lo = mid + 1;
        else hi = mid;
      }
      const count = lo ? ends[lo - 1] : 0;
      mesh.geometry.setDrawRange(0, count);
      mesh.visible = count > 0;
    }
  }

  /** Whether a material casts: not one the game's flag +0x5e leaves out (the track json's
   * shadows.noCast: glass, glows, beams), not blended or unlit (pfx sprites, marks, glows). */
  #castsMaterial(m) {
    if (!m || m.visible === false || this.noCast.has(m.name)) return false;
    if (m.blending === THREE.AdditiveBlending) return false;
    if (m.userData?.vu) return !m.userData.blend && m.userData.vu.shader !== 'unlit';
    if (m.isShaderMaterial || m.isMeshBasicMaterial) return false;
    return !(m.transparent && !(m.alphaTest > 0));
  }

  // ---- what moves: props, breakables, the level's moving props, power-up models ----------------

  /** Keeps a stand-in in the caster scene for every mesh that casts outside the level's still
   * models and the cars: same geometry, same bones (skinned), same instance matrices (instanced),
   * its world matrix and visibility copied each frame. The rules: a still model's (size and
   * rejection, Vu3dDrawStaticModelComponent) or an animated one's (0x14028c770: into every
   * cascade, rejection only), per stand-in here (#dynamicLayers) and per instance in its vertex
   * shader. The breakables' flying pieces and broken bits (userData.noShadow) cast none (the
   * game's breakable pieces have no drawShadow). */
  #dynamics() {
    // (their world matrices are the last picture's: the picture updates them after this; a
    // frame late is nothing for props that sway, and the cars' own are brought up to date)
    const scene = this.race.track.scene;
    const skip = this.#dynamicSkip();
    this.scanAge++;
    if (this.scanAge >= RESCAN_FRAMES || scene.children.length !== this.sceneCount) this.#scanDynamics(scene, skip);
    const moving = this.moving;
    if (moving?.caster) {                                              // hidden, gone or faded: its bone shrinks to nothing
      const bones = moving.caster.skeleton.bones;
      moving.sources.forEach((source, i) => {
        bones[i] = inScene(source, scene) && showing(source, scene) && opaqueEnough(source) ? source : HIDDEN;
      });
      moving.caster.skeleton.pose();
    }
    const skeletons = new Set();
    for (const [source, entry] of this.dynamics) {
      const proxy = entry.proxy;
      if (!inScene(source, scene)) {
        this.#dropProxy(entry);
        this.dynamics.delete(source);
        continue;
      }
      proxy.visible = showing(source, scene) && opaqueEnough(source);
      if (!proxy.visible) continue;
      proxy.matrixWorld.copy(source.matrixWorld);
      if (source.isInstancedMesh) {
        proxy.instanceMatrix = source.instanceMatrix;          // (pfx models swap theirs as they grow)
        proxy.count = source.count;
      } else if (source.isSkinnedMesh) {
        proxy.bindMatrixInverse.copy(source.bindMatrixInverse);
        skeletons.add(source.skeleton);
      }
    }
    for (const skeleton of skeletons) skeleton.update();       // once: the stand-ins' copies don't
  }

  #dynamicSkip() {
    return new Set([this.race.track.root, this.race.track.water?.group].filter(Boolean));
  }

  #scanDynamics(scene, skip) {
    this.scanAge = 0;
    this.sceneCount = scene.children.length;
    const cars = new Map(this.cars.map((c) => [c.racer.root, c.merged]));
    const found = [];
    const visit = (node, merged) => {
      if (node.userData?.noShadow) return;
      if (node.isMesh && !merged?.has(node) && !this.dynamics.has(node) && !this.moving?.set.has(node)) found.push(node);
      for (const child of node.children) visit(child, merged);
    };
    for (const child of scene.children) {
      if (skip.has(child) || child.isLight || child.isCamera) continue;
      visit(child, cars.get(child));
    }
    if (!this.moving) {
      // the first look: the still meshes the level moves (props rocking on their dummies' bones,
      // the level's moving props, attached models) go into one caster; the rest (instanced,
      // skinned, alpha-tested, and whatever turns up later) get stand-ins of their own
      const still = found.filter((n) => !n.isInstancedMesh && !n.isSkinnedMesh && this.#mergeable(n));
      this.moving = this.#mergeMoving(still);
      for (const n of found) if (!this.moving.set.has(n)) this.#addProxy(n);
    } else {
      for (const n of found) this.#addProxy(n);
    }
  }

  /** A still mesh the moving caster can take: its materials cast, none alpha-tested. */
  #mergeable(node) {
    const g = node.geometry;
    if (!g?.attributes.position) return false;
    const materials = [node.material].flat();
    if (!materials.some((m) => this.#castsMaterial(m))) return false;
    return materials.every((m) => !(m?.alphaTest > 0 && (m.map || m.uniforms?.uMap?.value)));
  }

  /** The moving still meshes as one skinned mesh (as a car's): each source mesh is a "bone" (its
   * world matrix as it is; a hidden one's shrinks to nothing), its vertices carry its bounding
   * sphere, and the vertex shader applies the still models' rules per source (size, rejection).
   * One draw a cascade (two with double-sided parts) instead of one per mesh. */
  #mergeMoving(sources) {
    const position = [];
    const skinIndex = [];
    const skinWeight = [];
    const sphere = [];
    const index = [[], []];
    const kept = [];
    for (const src of sources) {
      const g = src.geometry;
      const pos = g.attributes.position;
      const slot = kept.length;
      const materials = [src.material].flat();
      if (!g.boundingSphere) g.computeBoundingSphere();
      const s = g.boundingSphere;
      const base = position.length / 3;
      for (let i = 0; i < pos.count; i++) {
        position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        skinIndex.push(slot, 0, 0, 0);
        skinWeight.push(1, 0, 0, 0);
        sphere.push(s.center.x, s.center.y, s.center.z, s.radius);
      }
      const n = g.index ? g.index.count : pos.count;
      const ranges = Array.isArray(src.material) && g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
      for (const r of ranges) {
        const m = materials[r.materialIndex ?? 0] ?? materials[0];
        if (!this.#castsMaterial(m)) continue;
        const side = m.side === THREE.DoubleSide ? 1 : 0;
        for (let i = r.start; i < Math.min(r.start + r.count, n); i++) index[side].push(base + (g.index ? g.index.getX(i) : i));
      }
      kept.push(src);
    }
    const set = new Set(kept);
    if (!kept.length) return { caster: null, sources: [], set };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    geometry.setAttribute('aVuSphere', new THREE.Float32BufferAttribute(sphere, 4));
    geometry.setIndex([...index[0], ...index[1]]);
    geometry.addGroup(0, index[0].length, 0);
    geometry.addGroup(index[0].length, index[1].length, 1);
    const material = (side) => {
      const m = new THREE.MeshBasicMaterial({ colorWrite: false, side });
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.casterUniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${MERGED_RULE_PARS}`)
          .replace('#include <project_vertex>', `#include <project_vertex>\n${MERGED_RULE}`);
      };
      m.customProgramCacheKey = () => 'vu-moving-caster';
      return m;
    };
    const caster = new THREE.SkinnedMesh(geometry, [material(THREE.BackSide), material(THREE.DoubleSide)]);
    caster.name = 'shadow:moving';
    caster.matrixAutoUpdate = false;
    caster.matrixWorldAutoUpdate = false;
    caster.frustumCulled = false;
    caster.bindMode = THREE.DetachedBindMode;
    const skeleton = new THREE.Skeleton([...kept], kept.map(() => new THREE.Matrix4()));
    caster.bind(skeleton, new THREE.Matrix4());
    const pose = skeleton.update.bind(skeleton);               // posed once a frame (#dynamics)
    skeleton.update = () => {};
    skeleton.pose = pose;
    caster.layers.mask = CASCADE_BITS;
    this.casterScene.add(caster);
    this.stats.moving = { meshes: kept.length, vertices: position.length / 3 };
    return { caster, sources: kept, set };
  }

  #addProxy(source) {
    const g = source.geometry;
    if (!g?.attributes.position || source.isSprite || source.isPoints || source.isLine) return;
    const materials = [source.material].flat();
    if (!materials.some((m) => this.#castsMaterial(m))) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const animated = !!source.isSkinnedMesh;
    const s = g.boundingSphere;
    const rules = { uVuSphere: { value: new THREE.Vector4(s.center.x, s.center.y, s.center.z, s.radius) }, uVuMod: { value: 1 } };
    const depth = materials.map((m) => this.#proxyMaterial(m, animated, rules));
    const material = Array.isArray(source.material) ? depth : depth[0];
    let proxy;
    if (source.isInstancedMesh) {
      proxy = new THREE.InstancedMesh(g, material, 1);
      proxy.instanceMatrix = source.instanceMatrix;
      proxy.count = source.count;
    } else if (animated) {
      // its bones are posed once a frame (#dynamics): the stand-in's skeleton reads the source's
      // bone texture but doesn't pose it again for each cascade's draw
      const skeleton = source.skeleton;
      if (!skeleton.boneTexture) skeleton.computeBoneTexture();
      const shared = Object.create(skeleton);
      shared.update = () => {};
      proxy = new THREE.SkinnedMesh(g, material);
      proxy.bindMode = source.bindMode;
      proxy.bind(shared, source.bindMatrix);
      proxy.bindMatrixInverse.copy(source.bindMatrixInverse);
    } else {
      proxy = new THREE.Mesh(g, material);
    }
    proxy.frustumCulled = false;                               // #dynamicLayers culls
    proxy.name = `shadow:${source.name}`;
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorldAutoUpdate = false;
    proxy.layers.mask = 0;
    proxy.visible = false;
    this.casterScene.add(proxy);
    this.dynamics.set(source, { proxy, materials: depth, sphere: s.clone(), animated, world: new THREE.Sphere() });
  }

  /** Which cascades each stand-in goes into: those whose box holds a caster (an instance, for
   * instanced ones) not rejected by the rules; none, no draw. */
  #dynamicLayers(eye, frusta) {
    const count = [0, 0, 0, 0];
    const k2 = REJECTION * REJECTION;
    const moving = this.moving;
    if (moving?.caster) {                                      // the moving caster: the cascades any of its sources reaches
      let mask = 0;
      const bones = moving.caster.skeleton.bones;
      const world = TMP_SPHERE;
      for (let s = 0; s < bones.length && mask !== CASCADE_BITS; s++) {
        const source = bones[s];
        if (source === HIDDEN) continue;
        world.copy(source.geometry.boundingSphere).applyMatrix4(source.matrixWorld);
        const r = world.radius;
        if (r * r < k2 * world.center.distanceToSquared(eye)) continue;
        for (let i = 0; i < 4; i++) {
          const bit = 1 << CASCADE_LAYERS[i];
          if (!(mask & bit) && r >= this.texel4[i] && frusta[i].intersectsSphere(world)) mask |= bit;
        }
      }
      moving.caster.layers.mask = mask;
    }
    for (const entry of this.dynamics.values()) {
      const proxy = entry.proxy;
      if (!proxy.visible) continue;
      let mask = 0;
      const world = entry.world;
      const test = () => {
        const r = world.radius;
        if (r <= 0 || r * r < k2 * world.center.distanceToSquared(eye)) return;
        for (let i = 0; i < 4; i++) {
          const bit = 1 << CASCADE_LAYERS[i];
          if (mask & bit) continue;
          if ((entry.animated || r >= this.texel4[i]) && frusta[i].intersectsSphere(world)) mask |= bit;
        }
      };
      if (proxy.isInstancedMesh) {
        const a = proxy.instanceMatrix.array;
        for (let j = 0; j < proxy.count && mask !== CASCADE_BITS; j++) {
          TMP_M.fromArray(a, j * 16).premultiply(proxy.matrixWorld);
          world.copy(entry.sphere).applyMatrix4(TMP_M);
          test();
        }
      } else {
        world.copy(entry.sphere).applyMatrix4(proxy.matrixWorld);
        if (entry.animated) world.radius *= 1.5;                 // room for the pose
        test();
      }
      proxy.layers.mask = mask;
      for (let i = 0; i < 4; i++) if (mask & (1 << CASCADE_LAYERS[i])) count[i]++;
    }
    this.stats.dynamic = { proxies: this.dynamics.size, drawn: count };
  }

  /** A stand-in's depth material for one of its source's materials (nothing drawn for one that
   * casts none): back faces (both for double-sided), alpha-tested as the source is. */
  #proxyMaterial(m, animated, rules) {
    if (!this.#castsMaterial(m)) return new THREE.MeshBasicMaterial({ visible: false });
    const map = m.map ?? m.uniforms?.uMap?.value ?? null;
    const alpha = !!map && m.alphaTest > 0;
    const material = new THREE.MeshBasicMaterial({
      colorWrite: false,
      side: m.side === THREE.DoubleSide ? THREE.DoubleSide : m.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide,
      map: alpha ? map : null,
      alphaTest: alpha ? m.alphaTest : 0,
    });
    const uniforms = { ...this.casterUniforms, ...rules };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${animated ? '' : '#define VU_SIZE_RULE\n'}${PROXY_RULE_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${PROXY_RULE}`);
    };
    material.customProgramCacheKey = () => `vu-proxy-caster-${animated ? 'animated' : 'still'}`;
    return material;
  }

  #dropProxy(entry) {
    entry.proxy.removeFromParent();
    for (const m of entry.materials) m.dispose();
  }

  // ---- the receivers ------------------------------------------------------------------------

  /** Adds the shadow term to the materials under `root`. */
  #scan(root) {
    root.traverse((node) => {
      if (!node.isMesh) return;
      for (const m of [node.material].flat()) if (m) this.#patch(m);
    });
    this.seen.add(root);
    for (const child of root.children) this.seen.add(child);
  }

  /** Objects the race adds later at the top of the scene (drops, props). */
  #scanNew() {
    const scene = this.race.track.scene;
    for (const child of scene.children) {
      if (this.seen.has(child)) continue;
      this.seen.add(child);
      child.traverse((node) => {
        if (!node.isMesh) return;
        for (const m of [node.material].flat()) if (m) this.#patch(m);
      });
    }
  }

  #patch(m) {
    if (this.patched.has(m)) return;
    this.patched.add(m);
    let edit = null;
    let kind = null;
    if (m.isMeshLambertMaterial) {
      if (!receives(m.name)) return;
      [edit, kind] = [patchLambert, 'track'];
    } else if (m.isShaderMaterial && m.userData?.vu && m.userData.vu.shader !== 'unlit' && m.uniforms?.uFront) {
      if (!receives(m.name)) return;
      [edit, kind] = [patchVu, 'cars'];
    } else if (m.isShaderMaterial && m.name === 'Water' && m.uniforms?.uFoam) {
      [edit, kind] = [patchWater, 'water'];
    }
    if (!edit) return;
    this.stats.receivers[kind] = (this.stats.receivers[kind] ?? 0) + 1;
    const uniforms = this.uniforms;
    const before = m.onBeforeCompile;
    const beforeKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (shader, renderer) {
      before?.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      edit(shader);
      if (!shader.fragmentShader.includes('vuSunShadowAt(') && !warned.has(kind)) {
        warned.add(kind);
        console.warn(`shadows: couldn't add the shadow term to the ${kind} shaders`);
      }
    };
    m.customProgramCacheKey = function () {
      return `${beforeKey.call(this)}|vu-shadows`;
    };
    m.needsUpdate = true;
  }
}

// ---- matrices ---------------------------------------------------------------------------------

/** The light's frame (0x1402ac3f0), game axes: right r = normalize(d x a), up = r x d, looking
 * down d; a is (0.237, 1, -0.173) for steep light, else (0.237, -0.173, 1). */
function lightBasis(d) {
  const a = Math.abs(d[2]) >= 0.707 ? [0.237, 1, -0.173] : [0.237, -0.173, 1];
  const r = normal3(cross(d, a));
  const up = cross(r, d);
  return { r, up, d };
}

/** The light's view in scene axes (three.js: looking down its -Z), from its frame and eye (game). */
function lightView({ r, up, d }, eye, out) {
  const rs = [-r[0], r[2], r[1]];
  const us = [-up[0], up[2], up[1]];
  const ds = [-d[0], d[2], d[1]];
  const es = [-eye[0], eye[2], eye[1]];
  return out.set(
    rs[0], rs[1], rs[2], -dot(rs, es),
    us[0], us[1], us[2], -dot(us, es),
    -ds[0], -ds[1], -ds[2], dot(ds, es),
    0, 0, 0, 1,
  );
}

/** The game's cascade projection (0x1402dd530): the scale in steps of 1/64 of the box, the
 * centre on whole texels; box [minx, miny, mind, maxx, maxy, maxd] (d: along the rays). Depth
 * 0..1 over 0..maxd, as the game's; here in WebGL's -1..1. */
function snappedOrtho(box, size, out) {
  const [minx, miny, mind, maxx, maxy, maxd] = box;
  const sx = 64 / Math.ceil(64 / (2 / (maxx - minx)));
  const sy = 64 / Math.ceil(64 / (2 / (maxy - miny)));
  const sz = 64 / Math.ceil(64 / (1 / (maxd - mind)));
  const half = size * 0.5;
  const tx = Math.ceil((minx + maxx) * -0.5 * sx * half) / half;
  const ty = Math.ceil((miny + maxy) * -0.5 * sy * half) / half;
  const tz = Math.ceil(-mind * sz * 64) / 64;
  return out.set(
    sx, 0, 0, tx,
    0, sy, 0, ty,
    0, 0, -2 * sz, 2 * tz - 1,
    0, 0, 0, 1,
  );
}

/** A plain orthographic box, the same layout. */
function ortho(box, out) {
  const [minx, miny, mind, maxx, maxy, maxd] = box;
  const sx = 2 / (maxx - minx);
  const sy = 2 / (maxy - miny);
  const sz = 1 / (maxd - mind);
  return out.set(
    sx, 0, 0, -(minx + maxx) * 0.5 * sx,
    0, sy, 0, -(miny + maxy) * 0.5 * sy,
    0, 0, -2 * sz, 2 * (-mind * sz) - 1,
    0, 0, 0, 1,
  );
}

/** Clip space to a map's 0..1, with the game's half-texel offset (its u + 0.5 / size and, with
 * its rows going down, v + 0.5 / size: here v - 0.5 / size). */
function bias(size, out) {
  const h = 0.5 / size;
  return out.set(
    0.5, 0, 0, 0.5 + h,
    0, 0.5, 0, 0.5 - h,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
}

function setCamera(cam, view, proj) {
  cam.matrixWorldInverse.copy(view);
  cam.matrixWorld.copy(view).invert();
  cam.projectionMatrix.copy(proj);
  cam.projectionMatrixInverse.copy(proj).invert();
}

function depthTarget(width, height) {
  const depth = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = THREE.LinearFilter;         // the game's comparison sampler: linear (2x2 PCF)
  depth.magFilter = THREE.LinearFilter;
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: true, depthTexture: depth,
    generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  return target;
}

/** A car's box in its own frame (scene axes; the driver left out), and its centre and radius;
 * for the blob, scaled 1.5 times about the car's origin as the game's (0x14028f460). */
function carBox(racer, root, blob) {
  const inverse = new THREE.Matrix4().copy(racer.root.matrixWorld).invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const skip = racer.driverRoot;
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    for (let n = node; n && n !== root; n = n.parent) if (n === skip) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    part.copy(node.geometry.boundingBox).applyMatrix4(TMP_M.multiplyMatrices(inverse, node.matrixWorld));
    box.union(part);
  });
  if (box.isEmpty()) return null;
  if (blob) {
    box.min.multiplyScalar(BLOB.scale);
    box.max.multiplyScalar(BLOB.scale);
  }
  const centre = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return { centre, half, radius: half.length() };
}

function showing(node, root) {
  for (let n = node; n; n = n.parent) {
    if (!n.visible) return false;
    if (n === root) return true;
  }
  return true;
}

function inScene(node, scene) {
  for (let n = node; n; n = n.parent) if (n === scene) return true;
  return false;
}

/** Not faded below half (the game skips a model drawn below half opacity). */
function opaqueEnough(mesh) {
  for (const m of [mesh.material].flat()) {
    const o = m?.uniforms?.uOpacity?.value ?? (m?.transparent ? m.opacity : 1);
    if (o >= 0.5) return true;
  }
  return false;
}

/** A level mesh's shadow settings from its placement's node (tools/web_shadows.py extras):
 * { rejection, drawDistance }, or null when it casts none (Shadow off; sky, sprites, water). */
function placementRules(node, root) {
  let rejection;
  let drawDistance;
  for (let n = node; n && n !== root; n = n.parent) {
    const d = n.userData;
    if (d.castShadow === false || (NO_CAST_GROUPS.has(n.name) && n.parent?.parent === root)) return null;
    if (rejection === undefined && typeof d.rejection === 'number') rejection = d.rejection;
    if (drawDistance === undefined && typeof d.drawDistance === 'number') drawDistance = d.drawDistance;
  }
  return { rejection: rejection ?? 1, drawDistance: drawDistance ?? NO_DISTANCE };
}

/** The car's opacity now (the Skeleton's ghost: racer.setLook gives it materials of its own). */
function opacityOf(car) {
  const m = car.opacityMesh?.material;
  const first = Array.isArray(m) ? m[0] : m;
  return first?.uniforms?.uOpacity?.value ?? 1;
}

function squareTexture() {
  const n = 2 * SQUARE.length + 2;       // 88: the profile, its mirror, a 0 at each end
  const line = [0, ...SQUARE, ...[...SQUARE].reverse(), 0].map((v) => v / 255);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = Math.round(line[x] * line[y] * 255);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
function normal3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const CASCADE_BITS = CASCADE_LAYERS.reduce((mask, l) => mask | (1 << l), 0);
const warned = new Set();
const TMP_EYE = new THREE.Vector3();
const TMP_C = new THREE.Vector3();
const TMP_A0 = new THREE.Vector3();
const TMP_A1 = new THREE.Vector3();
const TMP_A2 = new THREE.Vector3();
const TMP_M = new THREE.Matrix4();
const TMP_VIEW = new THREE.Matrix4();
const TMP_PROJ = new THREE.Matrix4();
const TMP_BIAS = new THREE.Matrix4();
const TMP_SPHERE = new THREE.Sphere();
const TMP_BOX = new THREE.Box3();
// a hidden part's stand-in bone: every vertex at one point, nothing drawn
const HIDDEN = { matrixWorld: new THREE.Matrix4().makeScale(0, 0, 0) };
const TMP_SIZE = new THREE.Vector2();

// ---- the shaders' shadow term -----------------------------------------------------------------

// The sun's cascades (the game's receivers, e.g. Natural/SandTracks' pixel shader): the smallest
// cascade holding the point (tested from the biggest), one comparison of its map, filtered 2x2;
// outside all four (and without cascades: ShaderLOD 1, 2, or shadows off), the baked shadow
// (the scenery's COLOR1.a, the sea's water map; 1 for the cars).
const SHADOW_PARS = /* glsl */ `
uniform sampler2DShadow uVuShadowMap;
uniform mat4 uVuShadowMatrix[4];
uniform vec4 uVuShadowInfo;          // mode (1 sun, 2 drop), a cascade's uv clamp lo, hi
uniform vec3 uVuSunToward;           // towards the sun (scene axes)
float vuSunShadowAt( vec3 w, float baked ) {
  if ( uVuShadowInfo.x != 1.0 ) return baked;
  vec4 p = vec4( w, 1.0 );
  vec3 c = ( uVuShadowMatrix[ 3 ] * p ).xyz;
  if ( any( greaterThanEqual( abs( c - 0.5 ), vec3( 0.5 ) ) ) ) return baked;
  float layer = 3.0;
  vec3 t = ( uVuShadowMatrix[ 2 ] * p ).xyz;
  if ( all( lessThan( abs( t - 0.5 ), vec3( 0.5 ) ) ) ) { c = t; layer = 2.0; }
  t = ( uVuShadowMatrix[ 1 ] * p ).xyz;
  if ( all( lessThan( abs( t - 0.5 ), vec3( 0.5 ) ) ) ) { c = t; layer = 1.0; }
  t = ( uVuShadowMatrix[ 0 ] * p ).xyz;
  if ( all( lessThan( abs( t - 0.5 ), vec3( 0.5 ) ) ) ) { c = t; layer = 0.0; }
  vec2 cell = vec2( mod( layer, 2.0 ), floor( layer * 0.5 ) );
  vec2 uv = ( clamp( c.xy, uVuShadowInfo.y, uVuShadowInfo.z ) + cell ) * 0.5;
  return texture( uVuShadowMap, vec3( uv, c.z ) );
}
`;

// What the game draws over the ground afterwards, black and see-through: the cars' blobs and the
// player's drop shadow (the BlobShadow shader: black, alpha = texture.r * alpha).
const OVERLAY_PARS = /* glsl */ `
uniform sampler2D uVuBlobTex;
uniform vec4 uVuBlob[ ${MAX_BLOBS * 3} ];   // centre, alpha; axes over half sizes (xz); height window
uniform int uVuBlobCount;
uniform vec4 uVuDrop;                // alpha, window along the rays lo, hi
float vuOverlay( vec3 w, vec3 n ) {
  float keep = 1.0;
  if ( n.y > 0.0 ) {                 // the blob lies on up-facing ground (0x14028ed50)
    for ( int i = 0; i < ${MAX_BLOBS}; i ++ ) {
      if ( i >= uVuBlobCount ) break;
      vec4 a = uVuBlob[ i * 3 ];
      vec4 b = uVuBlob[ i * 3 + 1 ];
      vec4 h = uVuBlob[ i * 3 + 2 ];
      if ( w.y < h.x || w.y > h.y ) continue;
      vec2 d = w.xz - a.xz;
      vec2 uv = vec2( dot( d, b.xy ), dot( d, b.zw ) ) * 0.5 + 0.5;
      if ( any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) ) ) continue;
      keep *= 1.0 - a.w * texture2D( uVuBlobTex, uv ).r;
    }
  }
  if ( uVuShadowInfo.x == 2.0 && dot( n, uVuSunToward ) > 0.0 ) {   // ground facing the sun (0x1402aad40)
    float along = - dot( w, uVuSunToward );
    if ( along >= uVuDrop.y && along <= uVuDrop.z ) {
      vec3 c = ( uVuShadowMatrix[ 0 ] * vec4( w, 1.0 ) ).xyz;
      if ( all( lessThan( abs( c.xy - 0.5 ), vec2( 0.5 ) ) ) ) {
        vec2 uv = clamp( c.xy, uVuShadowInfo.y, uVuShadowInfo.z );
        float car = 1.0 - texture( uVuShadowMap, vec3( uv, 0.99999 ) );
        keep *= 1.0 - uVuDrop.x * car;
      }
    }
  }
  return keep;
}
`;

const LAMBERT_WORLD = /* glsl */ `
{
  vec4 vuW = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    vuW = batchingMatrix * vuW;
  #endif
  #ifdef USE_INSTANCING
    vuW = instanceMatrix * vuW;
  #endif
  vVuWorld = ( modelMatrix * vuW ).xyz;
}
`;

const DIRECTIONAL = 'getDirectionalLightInfo( directionalLight, directLight );';
const BAKED_FRONT = 'float vuFront = vVuBaked.a;';       // level-look.js's baked sun shadow

// The level's still models into the cascades (#statics): the game's rules per vertex's part.
const STATIC_CASTER_VERTEX = /* glsl */ `
attribute vec4 aVuPart;              // the part's bounding sphere (world): centre, radius
attribute vec2 aVuRule;              // its Rejection Scale Modifier, Draw Distance
uniform vec3 uVuEye;                 // the camera
uniform float uVuTexel4;             // 4 of the cascade's texels (m)
uniform float uVuReject;             // GfxComposer Rejection Scale
#ifdef VU_ALPHA
varying vec2 vVuUv;
#endif
void main() {
  vec3 d = aVuPart.xyz - uVuEye;
  float d2 = dot( d, d );
  float k = uVuReject * aVuRule.x;
  bool keep = aVuPart.w >= uVuTexel4 && aVuPart.w * aVuPart.w >= k * k * d2 && d2 < aVuRule.y * aVuRule.y;
#ifdef VU_ALPHA
  vVuUv = uv;
#endif
  gl_Position = keep ? projectionMatrix * viewMatrix * vec4( position, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

const STATIC_CASTER_FRAGMENT = /* glsl */ `
#ifdef VU_ALPHA
uniform sampler2D map;
uniform float uVuAlphaTest;
varying vec2 vVuUv;
#endif
void main() {
#ifdef VU_ALPHA
  if ( texture2D( map, vVuUv ).a < uVuAlphaTest ) discard;
#endif
  gl_FragColor = vec4( 1.0 );
}
`;

// The moving caster (#mergeMoving): each vertex's source mesh ("bone") and bounding sphere, then
// the still models' rules (size, rejection); a rejected source goes out of sight.
const MERGED_RULE_PARS = /* glsl */ `
attribute vec4 aVuSphere;            // the source mesh's bounding sphere (its own frame)
uniform vec3 uVuEye;
uniform float uVuTexel4;
uniform float uVuReject;
`;

const MERGED_RULE = /* glsl */ `
{
  mat4 vuB = getBoneMatrix( skinIndex.x );
  vec3 vuC = ( vuB * vec4( aVuSphere.xyz, 1.0 ) ).xyz;
  float vuR = aVuSphere.w * length( vuB[ 0 ].xyz );
  vec3 vuD = vuC - uVuEye;
  if ( vuR < uVuTexel4 || vuR * vuR < uVuReject * uVuReject * dot( vuD, vuD ) ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

// A moving caster's stand-in (#proxyMaterial): its bounding sphere per instance, then the rules
// (rejection; the size rule for still models); a rejected instance goes out of sight.
const PROXY_RULE_PARS = /* glsl */ `
uniform vec3 uVuEye;
uniform float uVuTexel4;
uniform float uVuReject;
uniform vec4 uVuSphere;              // the geometry's bounding sphere
uniform float uVuMod;                // Rejection Scale Modifier
`;

const PROXY_RULE = /* glsl */ `
{
  vec4 vuC = vec4( uVuSphere.xyz, 1.0 );
  float vuS = 1.0;
  #ifdef USE_INSTANCING
    vuC = instanceMatrix * vuC;
    vuS = length( instanceMatrix[ 0 ].xyz );
  #endif
  vuC = modelMatrix * vuC;
  vuS *= length( modelMatrix[ 0 ].xyz );
  float vuR = uVuSphere.w * vuS;
  vec3 vuD = vuC.xyz - uVuEye;
  float vuK = uVuReject * uVuMod;
  bool vuKeep = vuR * vuR >= vuK * vuK * dot( vuD, vuD );
  #ifdef VU_SIZE_RULE
    vuKeep = vuKeep && vuR >= uVuTexel4;
  #endif
  if ( ! vuKeep ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

/** The track's lit materials (MeshLambertMaterial, level-look.js): the front light (the one
 * shining the sun's way) times the shadow, the maps' inside the cascades, else the baked one
 * (level-look.js's vuFront, COLOR1.a; 1 for models without baked lighting); then the blobs and
 * the drop shadow over it all. */
function patchLambert(shader) {
  const lights = THREE.ShaderChunk.lights_fragment_begin;
  if (!lights.includes(DIRECTIONAL) || !shader.fragmentShader.includes('#include <fog_fragment>')) {
    console.warn('shadows: three.js lighting changed; the track gets no shadows');
    return;
  }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vVuWorld;')
    .replace('#include <project_vertex>', `#include <project_vertex>\n${LAMBERT_WORLD}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vVuWorld;\n${SHADOW_PARS}\n${OVERLAY_PARS}`);
  if (shader.fragmentShader.includes(BAKED_FRONT)) {
    shader.fragmentShader = shader.fragmentShader.replace(BAKED_FRONT, 'float vuFront = vuSunShadowAt( vVuWorld, vVuBaked.a );');
  } else {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_begin>', `float vuSun = vuSunShadowAt( vVuWorld, 1.0 );
vec3 vuSunView = normalize( ( viewMatrix * vec4( uVuSunToward, 0.0 ) ).xyz );
${lights.replace(DIRECTIONAL, `${DIRECTIONAL}\n\t\tif ( dot( directLight.direction, vuSunView ) > 0.999 ) directLight.color *= vuSun;`)}`);
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <fog_fragment>', `#include <fog_fragment>
{
  vec3 vuN = normalize( cross( dFdx( vVuWorld ), dFdy( vVuWorld ) ) );
  gl_FragColor.rgb *= vuOverlay( vVuWorld, vuN );
}`);
}

/** The cars' and drivers' materials (vu-material.js): the front light times the shadow. */
function patchVu(shader) {
  const line = 'vec3 light = uAmbient + uFront * max(-facing, 0.0) + uBack * max(facing, 0.0);';
  if (!shader.fragmentShader.includes(line)) {
    console.warn('shadows: vu-material.js changed; the cars get no shadows');
    return;
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('uniform vec3 uTint;', `uniform vec3 uTint;\n${SHADOW_PARS}`)
    .replace(line, 'vec3 light = uAmbient + uFront * max(-facing, 0.0) * vuSunShadowAt(vWorld, 1.0) + uBack * max(facing, 0.0);');
}

/** The sea (water.js): the game's Water/Shadow shaders take the shadow as the light between the
 * ambient and diffuse colours inside the cascades, the water map's (baked) light elsewhere. */
function patchWater(shader) {
  const colour = 'vec4 color = mix(mix(uAmbient, uDiffuse, map.r), reflection, fresnel);';
  const foam = 'mix(uFoamAmbient, uFoamDiffuse, map.r)';
  if (!shader.fragmentShader.includes(colour) || !shader.fragmentShader.includes(foam)) {
    console.warn('shadows: water.js changed; the sea gets no shadows');
    return;
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('uniform float uFoamSize;', `uniform float uFoamSize;\n${SHADOW_PARS}`)
    .replace(colour, `float vuLight = vuSunShadowAt(vWorld, map.r);
  vec4 color = mix(mix(uAmbient, uDiffuse, vuLight), reflection, fresnel);`)
    .replace(foam, 'mix(uFoamAmbient, uFoamDiffuse, vuLight)');
}
