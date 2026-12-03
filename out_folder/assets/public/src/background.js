// The 3D scene behind the home screen: the game's title backdrop (village, beach, boats)
// seen from the game's title camera, which holds still, with what the game animates there: the
// sea (water.js), the flowing waterfall, the sailboat rocking at its mooring and the seagulls
// circling over the bay, flapping or gliding.
//
// The seagulls are the game's rigged model (scenes/seagull.glb): each one in the scene is marked
// with it (extras.rig) and the clips its template picks from, and gets its own copy playing one
// of them, picked by weight as the game's random trigger does when the screen starts
// (Seagull_Flying 3 times in 4, Seagull_Coasting otherwise), looping.
//
// The scenery is lit as the game lights it (level-look.js).
//
// The graphics settings reach it through setDisplayScale (Resolution), setSafeZone (the picture
// shrinks towards the middle of the screen), setLowTextures (Hi-Res Textures off) and setWater
// (Water Reflection, Water Normal Map, Hi-Res Water Mesh).
//
// Like the game's front-end camera, the camera can glide to another of the game's views
// (moveCamera): eye, target and up blend from where it is towards the view with the smoothstep
// 3t^2 - 2t^3 (up made unit length again), over the time the screen asks for. The Credits screen
// looks up at the sky that way, where its fireworks (fireworks.js) go off, and the main menu
// looks at its board, where the Pro Tip poster (poster.js) stands. Like the game, the board's ad
// poster shows one of the game's three ads, picked at random for each visit, in place of its
// placeholder texture (title.json's textureSwaps).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Fireworks } from './fireworks.js';
import { hasAncestor, sceneryLights, sceneryMaterials, slide } from './level-look.js';
import { TipPoster } from './poster.js';
import { REFLECTED, Water } from './water.js';

THREE.ColorManagement.enabled = false;

const FOV = 66;                 // vertical field of view, measured from the game's title screen

export class TitleBackground {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;    // no conversion: see above
    // three.js reads back every new shader's logs to report errors, which waits for the compile
    // to finish (a stall): only when developing (?dev in the address)
    this.renderer.debug.checkShaderErrors = /[?&]dev(=|&|$)/.test(location.search);
    this.displayScale = 1;
    this.safeZone = 1;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0.55, 0.75, 0.95);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 30000);
    this.scrolling = [];         // textures the game slides along: { texture, loop: [u, v] seconds per repeat }
    this.images = new Map();     // each scene texture's image source: { full, half }
    this.lowTextures = false;
    this.waterOptions = {};
    this.views = {};             // the game's front-end views: { title, main, credits } -> { position, target, up }
    this.view = null;            // where the camera is: { eye, target, up }
    this.glide = null;           // a move between views: { from, to, time, duration }
    this.fireworks = null;
    this.tips = null;            // the main menu's Pro Tip poster
    this.lights = null;          // title.json's lights (the car select lights its car with them)
    this.ready = false;
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Load the scene. onProgress receives 0..1 while the model downloads. */
  async load(onProgress = () => {}) {
    const response = await fetch('assets/scenes/title.json');
    if (!response.ok) throw new Error(`title.json: ${response.status}`);
    const info = await response.json();
    const tipPoster = (info.posters ?? []).find((p) => p.template === 'UI/Poster_Tips');
    // each swapped texture's picture, picked now (the game's random trigger: all equally likely)
    const swaps = (info.textureSwaps ?? []).filter((t) => t.choices.length)
      .map((t) => ({ image: t.image, file: t.choices[Math.floor(Math.random() * t.choices.length)] }));
    const [gltf, water, fireworks, rigs, paper, pictures] = await Promise.all([
      new GLTFLoader().loadAsync('assets/scenes/title.glb', (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      }),
      Water.load(info.water),
      Fireworks.load().catch((error) => console.warn(error)),   // only the credits need them
      Promise.all((info.rigs ?? []).map((file) => new GLTFLoader().loadAsync(`assets/scenes/${file}`)
        .then((rig) => [file, rig], (error) => console.warn(error)))),   // without one, its props stay still
      tipPoster && loadImage('assets/ui/leaderboard_paper.png').catch((error) => console.warn(error)),
      Promise.all(swaps.map((t) => loadImage(`assets/${t.file}`).then((picture) => [t.image, picture],
        (error) => console.warn(error)))),                      // without one, the placeholder stays
    ]);
    this.#build(gltf, info, water, Object.fromEntries(rigs.filter(Boolean)), Object.fromEntries(pictures.filter(Boolean)));
    if (paper) {
      this.tips = new TipPoster(tipPoster, paper);
      this.scene.add(this.tips.mesh);
    }
    if (fireworks) {
      this.fireworks = fireworks;
      this.scene.add(fireworks.group);
    }
    onProgress(1);
  }

  #build(gltf, info, water, rigs, pictures) {
    const root = gltf.scene;
    this.lights = info.lights;
    this.scene.add(...sceneryLights(info.lights, REFLECTED));   // they light the reflection too
    const material = sceneryMaterials(info.scrollingMaterials ?? {}, this.scrolling);

    root.getObjectByName('Water')?.removeFromParent();   // the export's flat stand-ins: water.js draws the sea
    const animated = this.#addRigs(root, rigs);
    root.traverse((node) => {
      if (node.userData.reflect) node.traverse((part) => part.layers.enable(REFLECTED));
      if (!node.isMesh) return;
      const inSky = hasAncestor(node, 'Sky');
      node.material = Array.isArray(node.material) ? node.material.map((m) => material(m, inSky)) : material(node.material, inSky);
      for (const m of [node.material].flat()) {
        const picture = pictures[m.map?.name];
        if (picture && m.map.image !== picture) m.map = swapped(m.map, picture);
      }
    });
    root.traverse((node) => {
      for (const m of [node.material ?? []].flat()) {
        for (const key of ['map', 'emissiveMap']) {
          const source = m[key]?.source;
          if (source && !this.images.has(source)) this.images.set(source, { full: source.data, half: null });
        }
      }
    });
    this.setLowTextures(this.lowTextures, true);
    water.setOptions(this.waterOptions);
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of gltf.animations) this.mixer.clipAction(clip).play();   // e.g. the sailboat rocking
    for (const { rig, clip, timeFactor } of animated) this.mixer.clipAction(clip, rig).setEffectiveTimeScale(timeFactor).play();
    this.water = water;
    this.scene.add(root, water.group);
    this.scene.fog = new THREE.Fog(new THREE.Color(0.66, 0.79, 0.92), 260, 1600);

    this.views = info.cameras ?? { title: info.camera };
    this.heading = 'title';
    const title = this.views.title;
    this.view = {
      eye: new THREE.Vector3(...title.position),
      target: new THREE.Vector3(...title.target),
      up: new THREE.Vector3(...title.up),
    };
    this.#aim();
    this.ready = true;
  }

  /** Each prop marked with a rig (the seagulls) gets its own copy of the rigged model in place of
   * its still mesh, which stays as it is where the rig didn't load. Returns what to play:
   * [{ rig, clip, timeFactor }]. */
  #addRigs(root, rigs) {
    const marked = [];
    root.traverse((node) => {
      if (rigs[node.userData.rig?.file]) marked.push(node);
    });
    return marked.map((node) => {
      const { file, clips } = node.userData.rig;
      const rig = SkeletonUtils.clone(rigs[file].scene);
      rig.traverse((part) => {
        if (part.isMesh) part.frustumCulled = false;     // its wings reach past its resting shape
      });
      for (const still of node.children) still.visible = false;
      node.add(rig);
      const pick = clips[weighted(clips)];
      return { rig, clip: rigs[file].animations.find((a) => a.name === pick.name), timeFactor: pick.timeFactor };
    }).filter((a) => a.clip);
  }

  /** Glide to the game's view `name` ('title', 'credits') over `seconds` (the game's front-end
   * camera transition time: 1 s, 2 s into the credits), from wherever the camera is now. */
  moveCamera(name, seconds) {
    const view = this.views[name];
    if (!view || !this.view || name === this.heading) return;    // already there or on its way
    this.heading = name;
    const to = {
      eye: new THREE.Vector3(...view.position),
      target: new THREE.Vector3(...view.target),
      up: new THREE.Vector3(...view.up),
    };
    const from = { eye: this.view.eye.clone(), target: this.view.target.clone(), up: this.view.up.clone() };
    this.glide = seconds > 1.19e-7 ? { from, to, time: 0, duration: seconds } : null;
    if (!this.glide) {                                  // no time: straight there
      Object.assign(this.view, to);
      this.#aim();
    }
  }

  /** The glide's next step: the camera where it is at the glide's current time, then time on. */
  #glide(delta) {
    const g = this.glide;
    if (!g) return;
    if (g.time < g.duration) {
      const t = g.time / g.duration;
      const s = t * t * (3 - 2 * t);
      this.view.eye.lerpVectors(g.from.eye, g.to.eye, s);
      this.view.target.lerpVectors(g.from.target, g.to.target, s);
      this.view.up.lerpVectors(g.from.up, g.to.up, s).normalize();
      g.time += delta;
    } else {
      this.view.eye.copy(g.to.eye);
      this.view.target.copy(g.to.target);
      this.view.up.copy(g.to.up);
      this.glide = null;
    }
    this.#aim();
  }

  #aim() {
    this.camera.position.copy(this.view.eye);
    this.camera.up.copy(this.view.up);
    this.camera.lookAt(this.view.target);
    this.camera.updateMatrixWorld();
  }

  /** Resolution (the game's display scale): the picture is drawn at this share (0.5 to 1) of the
   * screen's resolution, and stretched to fill it. */
  setDisplayScale(scale) {
    if (scale === this.displayScale) return;
    this.displayScale = scale;
    this.resize();
  }

  /** Safe Zone: like every viewport of the game, the picture fills only this share (0.9 to 1)
   * of the screen's width and height, in the middle; the canvas is placed there by the CSS. */
  setSafeZone(share) {
    if (share === this.safeZone) return;
    this.safeZone = share;
    this.resize();
  }

  /** Hi-Res Textures off (the game's low texture LOD): every texture of the scene at half size. */
  setLowTextures(low, force = false) {
    if (low === this.lowTextures && !force) return;
    this.lowTextures = low;
    for (const [source, image] of this.images) {
      if (low && !image.half) {
        const { width, height } = image.full;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width >> 1);
        canvas.height = Math.max(1, height >> 1);
        canvas.getContext('2d').drawImage(image.full, 0, 0, canvas.width, canvas.height);
        image.half = canvas;
      }
      const data = low ? image.half : image.full;
      if (source.data !== data) {
        source.data = data;
        source.needsUpdate = true;
      }
    }
  }

  /** The sky cube map the scene's water reflects (the car select's cars reflect it too). */
  get skyCube() {
    return this.water?.uniforms.uCube.value ?? null;
  }

  /** The water's graphics settings: { reflection, normalMap, detail } (see water.js). */
  setWater(options) {
    this.waterOptions = { ...this.waterOptions, ...options };
    this.water?.setOptions(this.waterOptions);
  }

  /** The name of the graphics card drawing the scene, as the browser reports it. */
  gpuName() {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    // e.g. "ANGLE (NVIDIA, NVIDIA RTX A500 Laptop GPU (0x000025BD) Direct3D11 vs_5_0 ps_5_0, D3D11)"
    const card = /^ANGLE \([^,]*, (.+?)(?: \(0x[0-9A-Fa-f]+\))? (?:Direct3D|OpenGL|Vulkan|Metal)/.exec(name)?.[1] ?? name;
    return card.replace(/\((R|TM)\)/g, '').replace(/\s+/g, ' ').trim();
  }

  resize() {
    const w = Math.round(window.innerWidth * this.safeZone);
    const h = Math.round(window.innerHeight * this.safeZone);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * this.displayScale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    const time = performance.now() / 1000;
    const delta = Math.min(time - (this.time ?? time), 0.1);
    this.time = time;
    if (this.ready) {
      this.#glide(delta);
      this.mixer.update(delta);
      slide(this.scrolling, time);
      this.fireworks?.update(delta, this.camera);
      this.water.update(this.renderer, this.scene, this.camera, time);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

/** A copy of a scene texture showing another picture (a swapped texture). */
function swapped(texture, picture) {
  const copy = texture.clone();
  copy.source = new THREE.TextureSource(picture);
  copy.needsUpdate = true;
  return copy;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`${src} did not load`));
    image.src = src;
  });
}

/** A VuRandomTriggerEntity's choice: an index, by the entries' weights. */
function weighted(entries) {
  let r = Math.random() * entries.reduce((sum, e) => sum + e.weight, 0);
  const i = entries.findIndex((e) => (r -= e.weight) < 0);
  return i < 0 ? entries.length - 1 : i;
}
