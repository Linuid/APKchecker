// The championship podium, shown after an online cup: the game's Screens/SplitScreen_Podium
// (scenes/podium.json and podium.glb, from 9_web_assets.py --only podium; the addresses are the
// game's code in its exe). What it does, as the game does it:
// - The podium stands in the front end's own world (the Background screen's Zone04_Podium, about
//   470 m from the title camera): the screen sets the camera transition time to 0 (its
//   VuSetFrontEndCameraTransitionTimeEntity's default Time) and broadcasts ActivateCamera_Podium,
//   so the camera cuts to FrontEndCameraPodium. The stage (UI/Background_Podium) and its two small
//   torches, each with its flame (Fire/XXSmall) and its glow (a VuCoronaEntity), are the screen's.
// - The top three's cars (VuPodiumCarEntity Place 1..3) and the top four's drivers
//   (VuPodiumDriverEntity Place 1..4, 0x1400b8f50: the driver of the standings' row with that
//   rank; a place nobody has stays empty) stand where the screen puts them: the winner on top
//   playing Podium_First, the second Podium_Second (15 times in 16) or Podium_Second_02, picked
//   again each time one ends (a VuRandomTriggerEntity on OnAnimDone), the third
//   Standing_IdleSimple and the fourth, on the sand beside the stage, Podium_Last. All ten
//   drivers share the DriverA clips (podium/clips.glb). The drivers' Blend Time is 0: straight
//   cuts. Each stands raised by its UI Z Offset (DriverDB: Roller 0.12) and a car by its own (the
//   car select's), with the menus' blob shadows (ConstantDB Driver/BlobShadow: a 0.4 m circle,
//   alpha 0.6; Car/BlobShadow: the car's box x 1.5, alpha 0.6).
// - The standings (VuSplitScreenStandingsTableEntity) on a see-through panel at the right: a row
//   per racer, 62 apart, with place, name and points (font Large); the player's own row
//   highlighted. The heading is the cup's name (the game's says "Race Results": this remake
//   names the cup instead). Past 6 rows the panel grows and the rows close up, so all 10 fit.
// - The show (a VuMultiDelayEntity): fireworks LargeA, LargeB and MedA at 0, 1 and 2 s, again
//   6 s after the start plus 2 to 4 s (a VuDelayEntity: 2 s and up to 2 more), and so on; at 2 s
//   Continue appears with the focus, and from then any button or key (VuOnAnyButtonOrKeyEntity)
//   presses it: UI/Select, and the screen is gone.
// - The menu song goes on (the podium is in the front end, whose music is already playing).
// This remake adds the players' names over the drivers on the podium (several may race as the
// same driver) and the firework sound (the credits' Environment/Firework takes) with each firework.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { tap } from './game-button.js';
import { GarageModels } from './garage-models.js';
import { hasAncestor, sceneryMaterials } from './level-look.js';
import { MenuScreen } from './menu-screen.js';
import { fitText, unit } from './online/fit.js';
import { loadPfx, PfxWorld } from './pfx/pfx.js';
import { play } from './sound.js';
import { setSky, skyUniforms } from './vu-material.js';
import { REFLECTED } from './water.js';

const INFO = 'assets/scenes/podium.json';
const FIREWORK_SOUND = true;      // this remake's: the game's podium has no sound for its fireworks
const NAME_ABOVE = 1.95;          // m over a podium driver's feet: its name (without a head bone)
const NAME_OVER_HEAD = 0.75;      // m over its head bone (the neck): clear of the big cartoon head
const ROWS_FIT = 6;               // rows the game's panel holds (480 high, rows 62 apart from 110)
const DEG = Math.PI / 180;

export class PodiumScreen extends MenuScreen {
  /** background: the title scene (TitleBackground) the podium stands in; garage: ui/garage.json;
   * screens: main.js's screens (one still up when the podium comes, e.g. a menu when it is tried
   * from the console, is put aside meanwhile and comes back after). */
  constructor(element, input, background, garage, screens = []) {
    super(element, input);
    this.background = background;
    this.garage = garage;
    this.screens = screens;
    this.covered = [];            // the screens put aside while the podium shows
    this.sky = skyUniforms();
    this.models = new GarageModels(garage, this.sky);
    this.loading = null;          // promise of what the podium needs, once asked for
    this.world = null;            // { info, root, mixer, clips, flames, glows }, once loaded
    this.cast = [];               // this show's cars and drivers: { root, mixer, ... }
    this.shown = false;
    this.canLeave = false;
    this.frame = 0;
    this.show$ = 0;               // this show's number (a hide or a new show ends the one before)
    this.done = null;             // resolves the show's promise
    this.clock = 0;               // seconds since the show began (the screen's script time)
    const $ = (selector) => element.querySelector(selector);
    this.loadingScreen = document.getElementById('loading');
    this.heading = $('.podium__heading');
    this.table = $('.podium__table');
    this.tags = $('.podium__tags');
    this.continueButton = $('[data-action="continue"]');
    this.add('continue', this.continueButton, { press: () => this.#continue() });
    // any click or touch once Continue is there presses it too (the game's "any button or key")
    $('.podium__catch').addEventListener('pointerdown', (e) => {
      if (e.button === 0 && this.ready()) tap(this.continueButton, () => this.#continue());
    });
  }

  ready() {
    return this.active && !this.busy && this.canLeave;
  }

  /** Loads what the podium needs (the stage's corner of the front end, the clips, the pictures),
   * once: call it early (e.g. when a cup's last race starts) and show() is instant. A promise. */
  preload() {
    this.loading ??= this.#load().catch((error) => {
      this.loading = null;
      throw error;
    });
    return this.loading;
  }

  /** The podium: { title: the cup's name, rows: the final standings, best first: { name, driver,
   * car, paint, points, player, ai } (garage.json entries; player: this browser's own row) }.
   * Resolves true when the player leaves it (Continue), false if hide() put it away first. */
  async show({ title = '', rows = [] } = {}) {
    if (this.shown) this.hide();
    const run = ++this.show$;
    this.done?.(false);
    const finished = new Promise((resolve) => { this.done = resolve; });
    try {
      await this.preload();
    } catch (error) {
      console.error(error);
      if (run === this.show$) this.#finish(false);
      return finished;
    }
    if (run !== this.show$) return finished;           // hidden (or shown again) meanwhile
    rows = rows.filter(Boolean).slice(0, 10).map((row) => this.#resolve(row));
    await this.#cast(rows, run);
    if (run !== this.show$) return finished;
    await this.#warm();
    if (run !== this.show$) return finished;
    this.#enter(title, rows);
    return finished;
  }

  /** Puts the podium away at once (e.g. the connection dropped): the camera goes back where it
   * was, the podium's things go, and show()'s promise resolves false. */
  hide() {
    this.show$++;
    if (this.shown) {
      this.shown = false;
      cancelAnimationFrame(this.frame);
      this.element.hidden = true;
      this.element.classList.add('is-inactive');
      this.element.classList.remove('can-leave');
      this.active = false;
      this.busy = false;
      this.canLeave = false;
      this.#clearCast();
      this.background.fireworks?.clear();
      this.pfx?.clear();
      if (this.world) this.world.root.visible = false;
      this.#skyAt(null);
      if (this.returnTo) this.background.moveCamera(this.returnTo, 0);
      for (const screen of this.covered) {
        screen.element.hidden = false;
        screen.active = true;
      }
      this.covered = [];
    }
    this.#finish(false);
  }

  command() {
    if (!this.active || this.busy || !this.canLeave) return;
    tap(this.continueButton, () => this.#continue());   // any button or key presses Continue
  }

  // ---- loading ------------------------------------------------------------------------------

  async #load() {
    if (!this.background.ready) throw new Error('podium: the title scene has not loaded');
    const response = await fetch(INFO);
    if (!response.ok) throw new Error(`podium.json: ${response.status}`);
    const info = await response.json();
    const loader = new GLTFLoader();
    const [scene, clips, rig] = await Promise.all([
      loader.loadAsync('assets/scenes/podium.glb'),
      loader.loadAsync(`assets/${info.clips.file}`),
      Promise.all((info.rigs ?? []).map((file) => loader.loadAsync(`assets/scenes/${file}`)
        .then((gltf) => [file, gltf], (error) => console.warn(error)))),
    ]);
    const textures = await loadTextures({
      driver: info.shadows.driver.texture, car: info.shadows.car.texture,
      glow: info.torches[0]?.glow.texture ?? info.shadows.driver.texture,
    });
    setSky(this.sky, this.background.lights, this.background.skyCube);
    const world = { info, clips: new Map(clips.animations.map((c) => [c.name, c])), textures, flames: [] };
    world.root = this.#stage(scene, info, Object.fromEntries(rig.filter(Boolean)), world);
    world.glows = info.torches.map((t) => glowSprite(t, textures.glow));
    for (const glow of world.glows) world.root.add(glow.sprite);
    world.root.visible = false;
    this.background.scene.add(world.root);
    this.background.views.podium ??= info.camera;       // the game's FrontEndCameraPodium
    this.world = world;
    // the fire of the torches: the race's particle effects (their library is the page's)
    this.pfx = await loadPfx().then((library) => {
      // the flames' effects (and textures) join the page's library, if it doesn't have them yet
      for (const [name, tree] of Object.entries(info.effects ?? {})) if (!(name in library.trees)) library.trees[name] = tree;
      for (const [name, file] of Object.entries(info.effectTextures ?? {})) library.textureFiles[name] ??= file;
      library.preload(Object.keys(info.effects ?? {})).catch(() => {});
      return new PfxWorld(library, this.background.scene, { environment: this.background.skyCube });
    }).catch((error) => {
      console.warn(error);
      return null;
    });
    return world;
  }

  /** The podium's corner of the front end, lit and animated as the title scene is. */
  #stage(gltf, info, rigs, world) {
    const root = gltf.scene;
    root.name = 'Podium';
    root.getObjectByName('Water')?.removeFromParent();  // the sea is the title scene's (water.js)
    const material = sceneryMaterials(info.scrollingMaterials ?? {}, this.background.scrolling);
    const animated = [];
    root.traverse((node) => {
      if (rigs[node.userData.rig?.file]) animated.push(node);
    });
    root.traverse((node) => {
      if (node.userData.reflect) node.traverse((part) => part.layers.enable(REFLECTED));
      if (!node.isMesh) return;
      const inSky = hasAncestor(node, 'Sky');
      node.material = Array.isArray(node.material) ? node.material.map((m) => material(m, inSky)) : material(node.material, inSky);
    });
    // its textures follow Hi-Res Textures as the title scene's do (the background halves them)
    const images = this.background.images;
    root.traverse((node) => {
      for (const m of [node.material ?? []].flat()) {
        for (const key of ['map', 'emissiveMap']) {
          const source = m[key]?.source;
          if (source && images && !images.has(source)) images.set(source, { full: source.data, half: null });
        }
      }
    });
    this.background.setLowTextures?.(this.background.lowTextures, true);
    world.mixer = new THREE.AnimationMixer(root);
    for (const clip of gltf.animations) world.mixer.clipAction(clip).play();     // the seagulls circling
    // each seagull flaps or glides (its template's random pick, as the title scene's)
    for (const node of animated) {
      const { file, clips } = node.userData.rig;
      const rig = SkeletonUtils.clone(rigs[file].scene);
      rig.traverse((part) => { if (part.isMesh) part.frustumCulled = false; });
      for (const still of node.children) still.visible = false;
      node.add(rig);
      const pick = clips[weighted(clips)];
      const clip = rigs[file].animations.find((a) => a.name === pick.name);
      if (clip) world.mixer.clipAction(clip, rig).setEffectiveTimeScale(pick.timeFactor).play();
    }
    return root;
  }

  // ---- the show -----------------------------------------------------------------------------

  /** A row's driver, car and paint as garage.json entries (ids work too). */
  #resolve(row) {
    const find = (list, v) => (typeof v === 'string' ? list.find((e) => e.id === v) : v) ?? null;
    const driver = find(this.garage.drivers, row.driver) ?? this.garage.drivers[0];
    const car = find(this.garage.cars, row.car) ?? this.garage.cars[0];
    const paints = [car.paint, ...this.garage.paints, ...this.garage.drivers.map((d) => d.aiPaint).filter(Boolean)];
    const paint = find(paints, row.paint) ?? car.paint;
    return { ...row, driver, car, paint };
  }

  /** The cars of the top three and the drivers of the top four, where the screen puts them. */
  async #cast(rows, run) {
    const { info } = this.world;
    const jobs = [];
    for (const slot of info.cars) {
      const row = rows[slot.place - 1];
      if (row) jobs.push(this.#car(slot, row));
    }
    for (const slot of info.drivers) {
      const row = rows[slot.place - 1];
      if (row) jobs.push(this.#driver(slot, row));
    }
    const cast = (await Promise.all(jobs.map((job) => job.catch((error) => {
      console.warn(error);
      return null;
    })))).filter(Boolean);
    if (run !== this.show$) {
      for (const c of cast) c.dispose();
      return;
    }
    this.#clearCast();
    this.cast = cast;
    for (const c of cast) this.world.root.add(c.root);
  }

  async #car(slot, row) {
    const copy = await this.models.copy(row.car.file);
    await this.models.paint(copy.paints, row.paint);
    const root = placed(slot);
    copy.root.position.set(0, row.car.uiZOffset ?? 0, 0);        // raised along its up axis, as the car select's
    root.add(copy.root);
    const { min, max } = row.car.bounds;
    const shadow = this.world.info.shadows.car;
    const k = shadow.boxScale;
    root.add(blob(this.world.textures.car, shadow.alpha, (max[0] - min[0]) * k, (max[1] - min[1]) * k,
      -(min[0] + max[0]) * k / 2, (min[1] + max[1]) * k / 2));
    return { kind: 'car', place: slot.place, root, dispose: () => disposeCopy(root, copy.paints) };
  }

  async #driver(slot, row) {
    const copy = await this.models.copy(row.driver.file);
    const root = placed(slot);
    copy.root.position.set(0, this.world.info.driverZOffset?.[row.driver.id] ?? 0, 0);
    root.add(copy.root);
    const shadow = this.world.info.shadows.driver;
    root.add(blob(this.world.textures.driver, shadow.alpha, shadow.radius * 2, shadow.radius * 2, 0, 0));
    const mixer = copy.mixer ?? new THREE.AnimationMixer(copy.root);
    mixer.stopAllAction();
    const actor = { kind: 'driver', place: slot.place, row, root, mixer, slot, action: null, head: copy.root.getObjectByName('Head') };
    actor.play = () => {
      // the screen's pick (a random trigger's weights), a straight cut (Blend Time 0)
      const plays = slot.plays;
      const pick = plays.length > 1 ? plays[weighted(plays)] : plays[0];
      const clip = this.world.clips.get(pick?.clip);
      if (!clip) return;
      const action = mixer.clipAction(clip);
      mixer.stopAllAction();
      action.reset();
      action.setLoop(pick.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = !pick.loop;
      action.setEffectiveTimeScale(pick.timeFactor ?? 1);
      action.time = pick.start ?? 0;
      action.play();
      actor.action = action;
    };
    if (slot.again) mixer.addEventListener('finished', () => actor.play());   // OnAnimDone -> pick again
    actor.play();
    mixer.update(0);
    actor.dispose = () => {
      mixer.stopAllAction();
      disposeCopy(root, copy.paints);
    };
    return actor;
  }

  /** The cast's shaders made, and every picture the podium's view shows put on the graphics card,
   * before the podium shows, so its first frames don't stall. */
  async #warm() {
    const { renderer, scene, camera } = this.background;
    const root = this.world.root;
    const was = root.visible;
    root.visible = true;
    try {
      await renderer.compileAsync(root, camera, scene);
      const view = this.world.info.camera;
      const eye = camera.clone();
      eye.position.set(...view.position);
      eye.up.set(...view.up);
      eye.lookAt(...view.target);
      eye.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      const textures = new Set();
      scene.traverseVisible((node) => {
        if (!node.material || (node.isMesh && node.frustumCulled && !frustum.intersectsObject(node))) return;
        for (const m of [node.material].flat()) {
          for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
          for (const u of Object.values(m.uniforms ?? {})) if (u?.value?.isTexture) textures.add(u.value);
        }
      });
      for (const texture of textures) if (texture.image && !texture.isRenderTargetTexture) renderer.initTexture(texture);
    } catch (error) {
      console.warn(error);
    }
    root.visible = was;
  }

  #clearCast() {
    for (const c of this.cast) {
      c.root.removeFromParent();
      c.dispose();
    }
    this.cast = [];
    this.tags.replaceChildren();
  }

  /** The screen opens: the camera cuts to the podium, the panel is there, the show begins. */
  #enter(title, rows) {
    const bg = this.background;
    this.returnTo = bg.heading && bg.heading !== 'podium' ? bg.heading : this.returnTo ?? 'title';
    bg.moveCamera('podium', 0);
    this.#skyAt(this.world.info.camera.position);
    this.world.root.visible = true;
    this.covered = this.screens.filter((s) => s !== this && s.active && !s.element.hidden);
    for (const screen of this.covered) {
      screen.element.hidden = true;
      screen.active = false;
    }
    this.shown = true;
    this.element.hidden = false;
    this.element.classList.remove('is-inactive');
    this.active = true;
    this.busy = false;
    this.canLeave = false;
    this.continueButton.hidden = true;
    this.continueButton.classList.remove('is-selected');
    this.focused = null;
    this.#fill(title, rows);
    this.#nameTags();
    // the torches burn from the start
    for (const flame of this.world.flames) flame.stop(false);
    this.world.flames = this.pfx ? this.world.info.torches.map((t) => this.pfx.start(t.effect, { matrix: at(t.fire) })) : [];
    // the script's clock: fireworks, then Continue
    this.clock = 0;
    const show = this.world.info.fireworks;
    this.timeline = { next: 0, shots: show.shots.map((s) => ({ ...s, done: false })), loop: null, continueAt: show.continueAt ?? 2 };
    cancelAnimationFrame(this.frame);
    let last = performance.now();
    const tick = (now) => {
      if (!this.shown) return;
      this.#tick(Math.min((now - last) / 1000, 0.1));
      last = now;
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    this.#tick(0);
  }

  /** The panel's heading and table. */
  #fill(title, rows) {
    this.heading.textContent = title || this.world.info.ui.heading.text || 'Race Results';
    this.heading.style.fontSize = '';
    this.element.classList.toggle('is-long', rows.length > ROWS_FIT);
    this.element.style.setProperty('--n', String(rows.length));
    this.table.replaceChildren(...rows.map((row, i) => {
      const tr = document.createElement('div');
      tr.className = `podium__row${row.player ? ' is-player' : ''}`;
      tr.style.setProperty('--i', String(i));
      tr.innerHTML = '<span class="podium__cell podium__cell--place large-font"></span>'
        + '<span class="podium__cell podium__cell--name large-font"><span class="podium__name"></span></span>'
        + '<span class="podium__cell podium__cell--points large-font"></span>';
      const [place, cell, points] = tr.children;
      place.textContent = String(row.place ?? i + 1);
      cell.firstChild.textContent = rowName(row);
      if (row.ai) cell.insertAdjacentHTML('beforeend', '<span class="results__ai small-font">AI</span>');
      points.textContent = String(Math.round(row.points ?? 0));
      return tr;
    }));
    // names shrink to fit between the place and the points (the game's Shrink To Fit)
    const room = this.element.classList.contains('is-long') ? 225 : 235;   // up to the points' column
    for (const name of this.table.querySelectorAll('.podium__cell--name')) fitText(name, room);
    const wide = this.heading.offsetWidth / unit();
    if (wide > 460) this.heading.style.fontSize = `calc(var(--g) * ${(50 * 460 / wide).toFixed(2)})`;
  }

  /** The names over the podium's drivers (this remake's: several may race as the same one). */
  #nameTags() {
    this.tags.replaceChildren();
    for (const actor of this.cast) {
      if (actor.kind !== 'driver') continue;
      const tag = document.createElement('p');
      tag.className = `name-tag hud-small-font podium__tag${actor.row.player ? ' is-player' : ''}`;
      tag.textContent = rowName(actor.row);
      tag.hidden = true;
      actor.tag = tag;
      this.tags.append(tag);
    }
  }

  #tick(dt) {
    const world = this.world;
    // the screen starts once it can be seen: its clock waits while the loading screen covers it
    if (this.loadingScreen?.hidden === false) dt = 0;
    this.clock += dt;
    this.sky.uTime.value += dt;
    world.mixer.update(dt);
    for (const actor of this.cast) actor.mixer?.update(dt);
    this.#script();
    const camera = this.background.camera;
    this.pfx?.update(dt, camera);
    const box = this.background.renderer.domElement.getBoundingClientRect();
    for (const glow of world.glows) glow.update(camera, box);
    for (const actor of this.cast) if (actor.tag) placeTag(actor, camera, box);
  }

  /** The screen's script: the fireworks' multi-delay (again after its last output and a delay)
   * and Continue with its focus once its output comes. */
  #script() {
    const t = this.timeline;
    const show = this.world.info.fireworks;
    const since = this.clock - t.next;                 // time since the multi-delay was started
    for (const [i, shot] of t.shots.entries()) {
      if (shot.done || since < shot.time) continue;
      shot.done = true;
      this.background.fireworks?.start(`podium/${i}`, shot.effect, shot.position);
      if (FIREWORK_SOUND) play('firework');
    }
    if (show.again) {
      if (t.loop === null && since >= show.again.after) {
        const [delay, window] = show.again.delay;
        t.loop = this.clock + delay + Math.random() * window;   // the VuDelayEntity
      }
      if (t.loop !== null && this.clock >= t.loop) {           // it starts the multi-delay again
        t.next = t.loop;
        t.loop = null;
        for (const shot of t.shots) shot.done = false;
      }
    }
    if (!this.canLeave && this.clock >= t.continueAt) {
      this.canLeave = true;                              // one shot: Continue shows and takes the focus
      this.continueButton.hidden = false;
      this.element.classList.add('can-leave');
      this.select('continue');
    }
  }

  #continue() {
    if (!this.shown || !this.canLeave || this.busy) return;
    this.busy = true;
    play('select');
    const done = this.done;
    this.done = null;
    this.hide();
    done?.(true);
  }

  #finish(value) {
    const done = this.done;
    this.done = null;
    done?.(value);
  }

  /** The sky dome goes round the camera, as the game's sky box does (the title scene has it
   * placed round the title camera): over the podium while it shows, back after. */
  #skyAt(position) {
    const sky = this.background.scene.getObjectByName('Sky');
    if (!sky) return;
    sky.userData.home ??= sky.position.clone();
    const dome = sky.children[0];
    if (!position || !dome) {
      sky.position.copy(sky.userData.home);
      return;
    }
    sky.position.set(position[0] - dome.position.x, sky.userData.home.y, position[2] - dome.position.z);
  }
}

// ---- helpers ------------------------------------------------------------------------------------

/** A player's name, or an AI racer's driver. */
function rowName(row) {
  return row.ai || !row.name ? row.driver?.name ?? row.name ?? '' : row.name;
}

/** A group where a slot of the screen stands (glTF axes). */
function placed(slot) {
  const root = new THREE.Group();
  root.position.set(...slot.position);
  root.quaternion.set(...slot.quaternion);
  return root;
}

/** A blob shadow (the game's BlobShadow shader: black, alpha = texture red x alpha): a flat
 * square of w x d metres (the game's X by Y) centred at (x, z) in its parent's frame, just above
 * its feet. The game lays it on the ground's triangles; this one is flat. */
function blob(texture, alpha, w, d, x, z) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({
    color: 0x000000, alphaMap: texture, transparent: true, opacity: alpha, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.02, z);
  mesh.renderOrder = 1;
  return mesh;
}

/** A 4x4 matrix (the game's axes, three.js layout) at a point. */
function at([x, y, z]) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

/** A torch's glow (VuCoronaEntity, 0x1402a2cf0 / 0x1402a2fc0, as race/glow.js draws them): a square
 * Texture Size metres across at its place, added onto the picture over everything, turned by
 * (0.5 - u) x Rotation Amount (u: where it is across the screen), fading over the last Fade
 * Distance metres before Draw Distance. (The game also hides it while level geometry is in the
 * way; nothing is, here.) */
function glowSprite(torch, texture) {
  const g = torch.glow;
  const material = new THREE.SpriteMaterial({
    map: texture, color: new THREE.Color(g.color[0] / 255, g.color[1] / 255, g.color[2] / 255),
    blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, fog: false,
  });
  const sprite = new THREE.Sprite(material);
  const [x, y, z] = torch.corona;
  sprite.position.set(-x, z, y);
  sprite.scale.setScalar(g.size);
  sprite.renderOrder = 10;
  const amount = g.rotation * DEG;
  return {
    sprite,
    update(camera, box) {
      const d = camera.position.distanceTo(sprite.position);
      let alpha = (g.color[3] ?? 255) / 255;
      if (d > g.drawDistance) alpha = 0;
      else if (g.fadeDistance > 0 && d > g.drawDistance - g.fadeDistance) alpha *= (g.drawDistance - d) / g.fadeDistance;
      TMP.copy(sprite.position).project(camera);
      const u = (TMP.x + 1) / 2;
      material.rotation = (0.5 - u) * amount;
      material.opacity = alpha;
      sprite.visible = alpha > 0 && TMP.z < 1;
    },
  };
}

/** A podium driver's name over its head (following the head as the clip moves it). */
function placeTag(actor, camera, box) {
  if (actor.head) {
    actor.head.getWorldPosition(TMP);
    TMP.y += NAME_OVER_HEAD;
  } else {
    actor.root.getWorldPosition(TMP);
    TMP.y += NAME_ABOVE;
  }
  TMP.project(camera);
  const show = TMP.z < 1 && Math.abs(TMP.x) < 1.1 && Math.abs(TMP.y) < 1.1;
  if (show) {
    const x = box.left + ((TMP.x + 1) / 2) * box.width;
    const y = box.top + ((1 - TMP.y) / 2) * box.height;
    actor.tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
  if (actor.tag.hidden === show) actor.tag.hidden = !show;
}

function disposeCopy(root, paints) {
  root.traverse((node) => {
    if (node.isMesh && node.material?.alphaMap) {         // the blob shadows are this module's own
      node.geometry.dispose();
      node.material.dispose();
    }
  });
  for (const m of paints) m.dispose();                    // the copy's own paint materials
}

async function loadTextures(files) {
  const loader = new THREE.TextureLoader();
  const out = {};
  await Promise.all(Object.entries(files).map(async ([key, file]) => {
    const texture = await loader.loadAsync(`assets/${file}`);
    texture.colorSpace = THREE.NoColorSpace;
    out[key] = texture;
  }));
  return out;
}

/** A VuRandomTriggerEntity's pick: an index, by the entries' weights. */
function weighted(entries) {
  let r = Math.random() * entries.reduce((sum, e) => sum + (e.weight ?? 1), 0);
  const i = entries.findIndex((e) => (r -= e.weight ?? 1) < 0);
  return i < 0 ? entries.length - 1 : i;
}

const TMP = new THREE.Vector3();
