// A quick race, as the game runs one (its race project, HUDs and ConstantDB):
// 1. The cars stand on the track's starting grid (Gameplay_StartingGrid): the player at the
//    back, the five other drivers ahead, each in one of the game's AI cars (Names/AiCars) in their
//    own paint (DriverDB AiSkin), held on their spots until the start.
// 2. The level's cinematic intro: its camera shots one after another, each fading in and out,
//    between black bars (HUD_IntroCommon); any key, click or button skips it.
// 3. The start (ConstantDB StartLightSequence): "3" at 1 s, "2" at 2 s, "1" at 3 s, ". . ." a
//    second later and "Go!!" at 5 s, with the chase camera behind the player's car (CarDB Camera).
// 4. The race: the track's laps (ConstantDB QuickRace/LapCount, 2), with PLACE and LAP and the
//    lap line on the HUD. Every car drives on the game's own car physics (physics/): the player's
//    with the keyboard or a gamepad (drive-input.js), the others by the AI (ai-driver.js). A car
//    upside down, stuck or fallen off the track is put back on it (the game's recovery).
// 5. The finish: the player's place, big, while the car brakes to a stop; then (3 s later, the
//    post-game HUD's delay) the results.
// Along the way the cars take power-ups from the track's crates and use them, and the drivers'
// abilities charge up (power-ups.js, the effects in effects/).
import * as THREE from 'three';
import { GarageModels } from '../garage-models.js';
import { nameList } from '../online/fit.js';
import * as gfx from '../graphics.js';
import { loadAmmo } from '../physics/ammo.js';
import { loadPfx, PfxWorld } from '../pfx/pfx.js';
import { CarFluids, WaterSurfaces, directionalWaves, oceanWaves, sprayEmitter } from '../physics/fluids.js';
import { CarPhysics } from '../physics/car.js';
import { CollisionMesh } from '../physics/collision.js';
import { PhysicsWorld } from '../physics/world.js';
import { setSky, skyUniforms } from '../vu-material.js';
import { AiDriver } from './ai-driver.js';
import { AiPowerUpRace, AiPowerUps } from './ai-power-ups.js';
import { Breakables, loadBreakables } from './breakables.js';
import { LevelDynamics, loadDynamics } from './level-dynamics.js';
import { CarAudio, loadCarAudio } from './car-audio.js';
import { CarFx, EngineState } from './car-fx.js';
import { ChaseCamera } from './chase-camera.js';
import { ColorGrade } from './color-grade.js';
import { DriveInput } from './drive-input.js';
import { Drops } from './drops.js';
import { NetRace } from './net-race.js';
import { NetPanel } from './net-panel.js';
import { NameTags } from './name-tags.js';
import { muteCars } from './car-audio.js';
import { CarEffects } from './effects/car-effects.js';
import './effects/attached.js';
import './effects/buffs.js';
import './effects/victims.js';
import './effects/weapons.js';
import { Glow } from './glow.js';
import { CarPowerUps, Crates, loadPowerUps } from './power-ups.js';
import { PowerUpHud } from './power-up-hud.js';
import { Projectiles } from './projectiles.js';
import { Props } from './props.js';
import { RaceSounds } from './race-sounds.js';
import { Ragdolls } from './ragdoll.js';
import { Racer } from './racer.js';
import { SceneryBatches } from './scenery-batch.js';
import { Shadows } from './shadows.js';
import { attachment, carMatrix, compose, fromScene } from './space.js';
import { Track } from './track.js';
import { warmUp } from './warm-up.js';
import { WarningsHud, WrongWayDetector } from './warnings-hud.js';
import { WheelEffects } from './wheel-effects.js';

const START = [[1, '3'], [2, '2'], [3, '1'], [4, '. . .'], [5, 'Go!!']];   // StartLightSequence, HUD_StartLights
const GO = 5;                       // seconds from the start of the countdown to "Go!!"
const GO_SHOWN = 1;                 // seconds "Go!!" stays up
const RESULTS_DELAY = 3;            // the post-game HUD's Delay01
const FOV = 70;                     // ConstantDB Camera/VerticalFOV
const PLAY_INTRO = false;           // the level's cinematic intro before a Quick Race (web: off since v1.3, straight to the countdown)
const PACE = [0.9, 1.0];            // the AI drivers' pace, as a share of the racing line's speed
const WRONG_WAY_SPEED = 3;          // m/s backwards along the line: an AI car turned round (a web-only safety net)
// an AI car this far outside its track sector (its plan's: the main line) for this long is put
// back (a web-only safety net for the web's AI: the game has no such rule, and none for the player)
const OFF_TRACK = 40;
const OFF_TRACK_TIME = 2;
const FINISH_STEER_TIME = 5;        // s a car steers itself along the track past the line (0x14003fbb0: driver +0x448)
const RESEED = 30;                  // m: online, another browser's car this far from its s there is placed again
const MPH = 0.44704;
// the start boost (ConstantDB StartLightSequence): Power-Up pressed first between "Boostable" and
// "Start" arms it; at "BoostPoint", with the throttle down, the car gets BoostStart
const BOOSTABLE = 4.8;
const BOOST_POINT = 5.05;

let physicsData = null;
let raceSounds = null;             // the power-ups' sounds, loaded for the first race and kept

/** assets/physics.json (the cars' physics, the surfaces' grip, the recovery rules), once. */
function loadPhysics() {
  physicsData ??= fetch('assets/physics.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`physics.json: ${r.status}`))));
  return physicsData;
}

export class Race {
  constructor(renderer, garage, hud) {
    this.renderer = renderer;
    this.garage = garage;
    this.hud = hud;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 1000);
    this.onFinish = null;           // (results) => ...
    this.phase = 'loading';
    this.time = 0;
    this.clock = 0;
    this.timeScale = 1;             // for testing: frames of the race run per frame drawn
    this.autoPlayer = false;        // for testing: the AI drives the player's car
  }

  /** Loads the track, its collision and the six cars. choice: { track, car, driver, paint } from
   * the car select; skyCube: the front end's sky cube map, for tracks without water; online:
   * { net (a NetClient), race (the server's race: track, laps, host, grid) } for an online race,
   * whose field is the server's grid (up to 10 cars), or null for a quick race. */
  async load(choice, skyCube, onProgress = () => {}, online = null) {
    this.choice = choice;
    this.net = online ? new NetRace(this, online.net, online.race) : null;
    this.resultsShown = false;
    const [track, Ammo, data, rules, pfx, carAudio] = await Promise.all([
      Track.load(choice.track.id, (p) => onProgress(0.8 * p)),
      loadAmmo(),
      loadPhysics(),
      loadPowerUps(),
      loadPfx(),
      loadCarAudio().catch((error) => { console.warn(error); return null; }),
    ]);
    this.carAudio = carAudio;
    this.track = track;
    this.rules = rules;
    const [mesh, breakables, dynamics] = await Promise.all([
      CollisionMesh.load(`assets/${track.info.collision.file}`),
      loadBreakables(track.info.breakables),             // the props cars smash or push (breakables.js)
      loadDynamics(track.info.dynamics),                 // what moves, pushes or goes off (level-dynamics.js)
    ]);
    onProgress(0.85);
    const grip = track.info.collision.surfaces.map((name) => data.surfaces[name] ?? 0.5);
    this.world = new PhysicsWorld(Ammo, mesh, data.world, grip);
    this.recovery = data.recovery;
    this.physicsData = data;
    const sky = skyUniforms();
    setSky(sky, track.info.lights, track.water?.uniforms.uCube.value ?? skyCube);
    this.models = new GarageModels(this.garage, sky);
    this.racers = this.net ? this.#onlineField(this.net.info) : this.#field(choice);
    let loaded = 0;
    await Promise.all(this.racers.map((r) => r.load(this.models).then(() => onProgress(0.85 + 0.15 * (++loaded / this.racers.length)))));
    // on the grid: the player at the back, as the game starts them
    const line = track.line;
    const aiShared = new AiPowerUpRace(this, rules, rules.ai?.personality ?? {});
    this.aiShared = aiShared;
    this.racers.forEach((racer, i) => {
      racer.attach(new CarPhysics(this.world, data.cars[racer.car.id], data.recovery));
      racer.physics.racer = racer;
      racer.effects = new CarEffects(this, racer);
      // its engine (the sound's rpm and load), backfires and sounds (VuCarEngine, VuCarPfxController)
      racer.engine = new EngineState(racer.physics);
      racer.carFx = new CarFx(this, racer, racer.engine, {
        backFire: carAudio?.cars?.[racer.car.id]?.backFire ?? rules.carPfx?.cars?.[racer.car.id]?.BackFire,
        backFireMaxDuration: carAudio?.rules?.backFireMaxDuration ?? rules.carPfx?.backFireMaxDuration,
      });
      racer.audio = carAudio ? new CarAudio(this, racer, carAudio, { engine: racer.engine }) : null;
      const here = this.#drivesHere(racer);          // online: not a car another browser drives
      if (!racer.player && here) racer.aiPowerUps = new AiPowerUps(aiShared, racer, rules.ai?.skill ?? 2);
      const place = this.#gridPlace(i);
      const position = place ? place.position : sceneToGame(line.point(-8 * (i + 1)));
      const yaw = place ? place.yaw ?? Math.atan2(-place.forward[0], place.forward[1]) : line.headingAt(-8 * (i + 1));
      this.#put(racer, position, yaw);
      const at = line.project(gameToSceneVector(position));
      // where it is on the track, the game's way (track-sectors.js): its sector, section and laps
      racer.progress = line.sectors.progress().reset(racer.physics.pose(1, TMP_POSE).p);
      racer.state.s = racer.progress.s;
      racer.state.side = at.side;
      if ((!racer.player && here) || (racer.player && this.autoPlayer)) racer.ai = new AiDriver(line, racer.player ? 1 : racer.pace);
      racer.powerUps = new CarPowerUps(rules, racer.driver.id, racer.player);
      track.scene.add(racer.root);
    });
    this.player = this.racers.find((r) => r.player) ?? this.racers[this.racers.length - 1];
    if (this.net) {
      for (const r of this.racers) this.net.add(r);
      this.nameTags = new NameTags(this.hud.element);
      for (const r of this.racers) if (r.remote && !r.isAi) this.nameTags.add(r, r.name);
      this.netPanel = new NetPanel(this.hud.element, this.net);      // F8, or the pause menu's Network
      // a hidden tab isn't drawn (no frames): the race runs on a timer meanwhile, so this browser's
      // cars keep racing for the others (on the host's, the AI racers too)
      this.onVisibility = () => {
        clearInterval(this.hiddenTimer);
        this.hiddenTimer = document.hidden ? setInterval(() => this.#hiddenFrame(), 50) : null;
      };
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    this.chase = new ChaseCamera(this.camera, data.cars[this.player.car.id]);
    this.input = new DriveInput();
    // the particle effects, the shiny ones reflecting the level's sky; the crates' are loaded
    // before the race shows, the rest while the intro runs
    this.pfx = new PfxWorld(pfx, track.scene, { environment: this.models.sky.uCube.value });
    this.#floating(track, data);
    this.projectiles = new Projectiles(this);
    this.props = new Props(this);
    // every car's tyre tracks and wheel dust (VuTireTrackManager, VuCarPfxController; wheel-effects.js)
    this.wheelFx = new WheelEffects(this, data, rules);
    this.drops = new Drops(this);
    this.breakables = new Breakables(this, breakables);
    // a missile's flight ends at a breakable prop too, which breaks (the missiles ask drops.missileHit)
    const missileHit = this.drops.missileHit.bind(this.drops);
    this.drops.missileHit = (p0, p1, v) => missileHit(p0, p1, v) || this.breakables.missileHit(p0, p1, v);
    this.ragdolls = new Ragdolls(this);
    this.crates = new Crates(track.info.crates ?? [], this.pfx);
    this.startBoost = { pressed: false, armed: false, done: false };
    this.powerUpHud ??= new PowerUpHud(this.hud.element.querySelector('.power-up-hud'), rules);
    this.warningsHud ??= new WarningsHud(this.hud.element);
    this.wrongWay = new WrongWayDetector({ recoveryTime: data.recovery.wrongWayTime });
    // the level's out-of-bounds boxes (VuOutOfBoundsBoxEntity), each with a bounding sphere
    this.outOfBounds = (track.info.outOfBounds ?? []).map((b) => ({ ...b, radius: Math.hypot(...b.half) }));
    raceSounds ??= new RaceSounds(rules.sounds ?? {});
    this.sounds = raceSounds;
    // the level's force affectors, script, motions, springs, geysers, bats, NPCs (level-dynamics.js)
    this.dynamics = new LevelDynamics(this, dynamics);
    // the sun's lens flare and the lamps' glows (glow.js); the level's colour correction (color-grade.js)
    this.glow = track.info.glow ? new Glow(this, track.info.glow) : null;
    this.grade = track.info.glow?.colorCorrection ? new ColorGrade(track.info.glow.colorCorrection) : null;
    await this.#preload(rules, pfx);
    // the cars' shadows: the sun's cascades, the blobs, the drop shadow (shadows.js)
    this.shadows = new Shadows(this);
    // the level's still parts merged into few draw calls (after the shadows took their casters)
    const perf = perfOptions();
    if (perf.batch !== false) this.scenery = new SceneryBatches(track);
    // every shader the race may need compiled now, every texture uploaded (no hitch at a first sight)
    if (perf.warm !== false) this.warmKept = await warmUp(this);
    this.#hold(true);
    this.phase = 'ready';
  }

  /** Floating (physics/fluids.js, the game's VuFluidsObject and chassis): every car's hull in the
   * track's water and lava, riding their waves as drawn (the ocean's and the level's swells), and
   * its spray (Car/Spray) along its water line. */
  #floating(track, data) {
    const uniforms = track.water?.uniforms ?? null;
    const ocean = uniforms ? oceanWaves(uniforms) : null;
    const list = track.info.water?.directionalWaves ?? [];
    const swell = uniforms && list.length ? directionalWaves(list, () => uniforms.uTime.value) : null;
    const waves = ocean || swell ? (x, y, out) => { ocean?.(x, y, out); swell?.(x, y, out); } : null;
    const surfaces = WaterSurfaces.fromTrack(track.info, { waves });
    this.floats = surfaces.list.length > 0;
    if (!this.floats) return;
    const sprayMesh = Object.values(data.cars).find((c) => c.fluids?.meshAsset === 'Car/Buggy/Buggy_Fluid')?.fluids.mesh;
    for (const r of this.racers) {
      const spec = data.cars[r.car.id]?.fluids;
      if (!spec) continue;
      r.physics.fluids = new CarFluids(spec, surfaces, { recoverySpeed: data.recovery.waterSpeed, sprayMesh });
      let emitter = null;
      const matrix = new Array(16);
      const spray = this.pfx.start('Car/Spray', { follow: () => carMatrix(r.physics, r.alpha ?? 1, matrix) });
      spray.setSource((dt, props) => r.physics.fluids.spray(r.physics, dt, (emitter ??= sprayEmitter(props)),
        [this.pfx.cam.ex, this.pfx.cam.ey, this.pfx.cam.ez]));
      r.wheelSplashes = [];
    }
  }

  /** A car and the water, each frame (VuCarEntity::tick 0x140028f70): its splash sounds, the big
   * splash of a hard landing in it, the wheels' splashes, lava's burn, and putting it back once
   * it floats slower than WaterRecoverySpeed. */
  #water(r, dt, racing) {
    const car = r.physics;
    if (!car.fluids) return;
    // the small splash sounds only for the player's car, as in the game
    const ev = car.fluids.frame(car, dt, { ghost: r.effects.ghost, audible: r === this.player });
    if (ev.bigSplash) {
      this.pfx.start(ev.bigSplash.effect, { matrix: ev.bigSplash.matrix });
      r.audio?.bigSplash();
    }
    if (ev.splash) r.audio?.splash(ev.splash.intensity);
    if (ev.lavaBurn && !r.remote && !r.effects.has('VuCarOnFireEffect')) r.effects.apply('LavaBurn', null);
    // finished cars too: past the line the driver's +0x444 lets the car tick's recoveries run again
    if (ev.recover && racing && !r.remote && !car.crashed && !r.effects.ghost) this.recover(r, 'water');
    // Car/WheelSplash/Big at each wheel while the water is between its tyre's bottom and top
    car.fluids.wheelSplashes(car).forEach((w, i) => {
      let s = r.wheelSplashes[i];
      if (w.on && !s) {
        s = r.wheelSplashes[i] = { position: w.position, matrix: new Array(16) };
        s.fx = this.pfx.start('Car/WheelSplash/Big', { follow: () => compose(s.position, [0, 0, 0, 1], 1, s.matrix) });
      } else if (w.on) {
        s.position = w.position;
      } else if (s) {
        s.fx.stop(true);
        r.wheelSplashes[i] = null;
      }
    });
  }

  /** Everything the race may show or play, there before it starts (nothing pops in later): every
   * particle effect with its textures and models, the power-ups' models, the HUD's power-up and
   * ability icons and the drivers' faces, and the sounds. */
  async #preload(rules, pfx) {
    const picture = (src) => {
      const img = new Image();
      img.src = src;
      return img.decode();
    };
    const icons = [
      ...Object.values(rules.powerUps ?? {}).map((p) => p.icon),
      ...Object.values(rules.drivers ?? {}).map((d) => d.icon),
      ...this.garage.drivers.map((d) => d.portrait),
    ].filter(Boolean);
    await Promise.all([
      pfx.preload(Object.keys(pfx.trees)),
      ...Object.values(rules.models ?? {}).map((file) => this.models.model(file)),
      ...[...new Set(icons)].map((src) => picture(`assets/${src.replace(/^assets\//, '')}`)),
      this.sounds.ready(),
      this.carAudio && CarAudio.preload(this.carAudio, this.racers),
      this.wheelFx?.ready(),
    ].map((job) => Promise.resolve(job).catch((error) => console.warn('preload:', error))));
  }

  /** Online: the cars of the server's grid, front first: the players' with their names and the
   * cars, drivers and paints they chose, the AI racers' in their drivers' own paints. */
  #onlineField(info) {
    const { cars, drivers } = this.garage;
    return info.grid.map((entry) => {
      const car = cars.find((c) => c.id === entry.choice?.car) ?? cars[0];
      const driver = drivers.find((d) => d.id === entry.choice?.driver) ?? drivers[0];
      const racer = new Racer({ car, driver, paint: paintOf(this.garage, car, driver, entry.choice?.paint, entry.ai),
        player: entry.id === this.net.id }, PACE[0] + Math.random() * (PACE[1] - PACE[0]));
      Object.assign(racer, { netId: entry.id, name: entry.name, owner: entry.owner, isAi: !!entry.ai });
      return racer;
    });
  }

  /** Whether this browser drives the car (always, but online the others' cars). */
  #drivesHere(racer) {
    return !this.net || this.net.owns(racer);
  }

  /** Grid place i: the level's (6: #Gameplay/Gameplay_StartingGrid, (+-3, -8 - 4i) from the start),
   * and for more cars online the last row's two places on back along the racing line, 8 m a row
   * (round the bends as the line goes). */
  #gridPlace(i) {
    const grid = this.track.info.grid;
    if (i < grid.length || grid.length < 2) return grid[Math.min(i, grid.length - 1)];
    const base = grid[grid.length - 2 + ((i - grid.length) % 2)];
    const back = 8 * (Math.floor((i - grid.length) / 2) + 1);
    const line = this.track.line;
    const at = line.project(gameToSceneVector(base.position));
    const p = line.point(at.s - back, at.side, TMP_V);
    return { position: [-p.x, p.z, p.y], yaw: line.headingAt(at.s - back) };
  }

  /** Online: the new host's browser drives an AI racer from here on (its driver and power-ups). */
  driveAi(racer) {
    racer.ai = new AiDriver(this.track.line, racer.pace);
    racer.aiPowerUps = new AiPowerUps(this.aiShared, racer, this.rules.ai?.skill ?? 2);
  }

  /** The five other drivers, in AI cars (no two the same) and their own paint, then the player. */
  #field(choice) {
    const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    const drivers = shuffle(this.garage.drivers.filter((d) => d.id !== choice.driver.id)).slice(0, 5);
    const cars = shuffle(this.garage.aiCars.map((id) => this.garage.cars.find((c) => c.id === id)).filter(Boolean));
    const field = drivers.map((driver, i) => new Racer({ car: cars[i % cars.length], driver, paint: driver.aiPaint ?? cars[i % cars.length].paint, player: false },
      PACE[0] + Math.random() * (PACE[1] - PACE[0])));
    field.push(new Racer({ car: choice.car, driver: choice.driver, paint: choice.paint, player: true }, 1));
    return field;
  }

  /** Puts a car on the track at `position` (its model origin, game axes) facing `yaw`, its tyres
   * just above the ground below. */
  #put(racer, position, yaw) {
    const car = racer.physics;
    const hit = this.world.raycast(position[0], position[1], position[2] + 4, 0, 0, -1, 30);
    const ground = hit ? position[2] + 4 - hit.t : position[2];
    const tyres = Math.max(...car.wheels.map((w) => w.radius - w.hub[2]));
    car.place([position[0], position[1], ground + tyres + 0.05], yaw);
    racer.sync(0, 0);
  }

  /** Holds every car on its spot, without throttle or steering (before the start), or lets go. */
  #hold(on) {
    for (const r of this.racers) {
      r.physics.disabled = on;
      r.physics.holdHere(on);
    }
  }

  /** Starts the countdown (or first the level's intro, with PLAY_INTRO). */
  start() {
    this.hud.show(this.racers, this.track.laps);
    if (this.net) {                   // online: no intro; the countdown starts on the server's clock
      this.phase = 'waiting';
      this.hud.intro(false);
      this.hud.fade(0);
      this.hud.playing(true);
      this.hud.countdown('');
      this.chase.reset();
      this.hud.notice('Waiting for everyone to load...', true);
      this.net.ready();
      return;
    }
    if (PLAY_INTRO && this.track.intro.length) this.#intro(0);
    else this.#countdown();
  }

  /** The AI drives the player's car too (for trying things out from the browser's console). */
  autopilot(on = true) {
    this.player.ai = on ? new AiDriver(this.track.line, 1) : null;
  }

  /** Puts a power-up in a car's slot (the player's by default; for trying them out from the
   * browser's console): bbr.race.give('Fireball', 3). */
  give(name, charges = 1, racer = this.player) {
    const slot = racer.powerUps.slot;
    Object.assign(slot, { name, charges, seq: racer.powerUps.seq++, spinning: false, spinTime: 0 });
  }

  /** Any key, click or button during the intro skips it (the game's SkipIntro). */
  skip() {
    if (this.phase === 'intro') this.#countdown();
  }

  #intro(shot) {
    this.phase = 'intro';
    this.shot = shot;
    this.time = 0;
    this.hud.intro(true);
  }

  /** Online, until the server's 'go': the cars on the grid, the countdown not started. */
  #waitingFrame() {
    const t = this.net.countdownTime();
    if (t === null || t < 0) {
      this.#waitingNotice();
      return;
    }
    this.hud.notice('');
    this.#countdown();
    this.time = t;
  }

  /** Online, until the go: who the race still waits for, and how long at most. */
  #waitingNotice() {
    const { names, left } = this.net.loading?.() ?? { names: [], left: null };
    const who = names.length ? `Waiting for ${nameList(names)} to load...` : 'Waiting for everyone to load...';
    const text = names.length && left !== null ? `${who} Starting in ${left} s.` : who;
    if (text === this.waitingText) return;
    this.waitingText = text;
    this.hud.notice(text, true);
  }

  #countdown() {
    this.phase = 'countdown';
    this.time = 0;
    this.hud.intro(false);
    this.hud.fade(0);
    this.hud.playing(true);
    this.powerUpHud.show(this.player.driver.id);      // HUD_Buttons is on from the pre-game HUD
    this.wrongWay.reset();
    this.warningsHud.hide();
    this.chase.reset();
    for (const r of this.racers) r.physics.revving = true;     // PreGame: every engine revs on its own
    // the level's OnPreGameEnter: the starting line's banner rises on its balloons, their burners fire
    this.track.preGame();
    for (const e of this.track.info.animated?.preGameEffects ?? []) {
      this.pfx.start(e.effect, { matrix: e.matrix }, { scale: e.scale ?? 1 });
    }
  }

  /** Online, while the tab is hidden: the race's time since the last frame, in physics-sized
   * frames (a second at most: a browser may run the timer seldom), nothing drawn. */
  #hiddenFrame() {
    if (this.phase === 'loading') return;
    const now = performance.now() / 1000;
    let behind = Math.min(now - (this.last ?? now), 1);
    this.last = now;
    const most = this.world.maxSubSteps * this.world.fixedStep;
    while (behind > 1e-4) {
      const dt = Math.min(behind, most);
      this.frameAt = now - (behind - dt);      // (online: the moment this update's time ends)
      this.#update(dt);
      behind -= dt;
    }
    for (const r of this.racers) r.sync(this.world.alpha, 0);
  }

  /** Whether the pause menu can open now: from the countdown until the results (not during the
   * intro, which any button skips). */
  canPause() {
    return ['waiting', 'countdown', 'racing', 'finished'].includes(this.phase) && !this.resultsShown;
  }

  /** The pause menu (a quick race): the race stops where it is, its sounds with it, the HUD put
   * away; the picture stays. Off: on from where it stopped. */
  pause(on) {
    if (this.paused === on) return;
    this.paused = on;
    this.sounds?.pause(on);
    muteCars(on);
    this.hud.element.classList.toggle('is-paused', on);
    this.last = performance.now() / 1000;       // no jump in time after it
  }

  /** The pause menu online: the race goes on (the others race on), the HUD is put away and the
   * player's car drives itself meanwhile (the AI's line and speed; its power-up buttons are the
   * menu's). Off: the player drives again (the AI keeps a car that has finished). */
  menu(on) {
    if (this.inMenu === on) return;
    this.inMenu = on;
    this.hud.element.classList.toggle('is-paused', on);
    if (on && !this.player.ai) {
      this.menuDriver = new AiDriver(this.track.line, 1);
      this.player.ai = this.menuDriver;
    } else if (!on && this.menuDriver) {
      if (this.player.ai === this.menuDriver && this.player.state.finished === null) this.player.ai = null;
      this.menuDriver = null;
    }
  }

  /** Called every frame. */
  render() {
    const now = performance.now() / 1000;
    this.last ??= now;
    // no more time a frame than the physics steps (6 of 1/90 s), so the race's clock keeps to it;
    // paused, none: the picture stays as it was
    const dt = this.paused ? 0 : Math.min(now - this.last, this.world ? this.world.maxSubSteps * this.world.fixedStep : 0.1);
    this.last = now;
    this.frameAt = now;                // online: the moment the frame's time ends (net-race.js's clock)
    if (this.phase === 'loading') return;
    if (!this.paused) for (let i = 0; i < this.timeScale; i++) this.#update(dt);
    for (const r of this.racers) r.sync(this.world.alpha, dt);
    this.ragdolls.update();
    if (this.phase !== 'intro' && !this.paused) {
      const raycast = (...ray) => this.world.raycast(...ray);
      const thrown = this.ragdolls?.of(this.player);
      if (thrown) this.chase.follow(dt, thrown.position(), thrown.velocity(), raycast);
      else {
        const pose = this.player.physics.pose(this.world.alpha, TMP_POSE);
        // the camera leans with the steering; with Tilt, with the phone's own angle (the game's)
        this.chase.update(dt, pose, this.player.physics, this.input?.cameraSteering ?? this.player.physics.steering, raycast, this.phase === 'finished');
      }
    }
    const size = this.renderer.getDrawingBufferSize(TMP_SIZE);
    if (size.y > 0 && Math.abs(this.camera.aspect - size.x / size.y) > 1e-4) {
      this.camera.aspect = size.x / size.y;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.nameTags?.update(this.camera, this.renderer.domElement);
    this.netPanel?.update(dt);
    const e = this.camera.matrixWorld.elements;          // the listener: the camera, in game axes
    this.sounds.update([-e[12], e[14], e[13]], [-e[0], e[2], e[1]]);
    this.models.sky.uTime.value = this.clock;
    // the wheels' tracks and dust where the cars are drawn (the race's time: none while paused)
    this.scenery?.update(this.camera);               // the game's Draw Distances for this eye
    this.wheelFx?.update(dt * this.timeScale, this.camera);
    this.pfx.update(dt, this.camera);
    this.glow?.update(dt, this.camera);
    this.track.update(this.renderer, this.camera, this.clock, dt);
    this.shadows?.update(this.camera);           // after the sea's mirror, which has none
    // through the level's colour correction when the setting is on (Effects/ColorCorrection)
    const graded = gfx.get('colorCorrection') && this.grade?.render(this.renderer, this.track.scene, this.camera, [-e[12], e[14], e[13]]);
    if (!graded) this.renderer.render(this.track.scene, this.camera);
    this.shadows?.done();
  }

  /** One frame of the race: the phase, the drivers, the cars and the physics. */
  #update(dt) {
    this.clock += dt;
    this.time += dt;
    if (this.phase === 'intro') this.#introFrame();
    else if (this.phase === 'waiting') this.#waitingFrame();
    else if (this.phase === 'countdown') this.#countdownFrame();
    else if (this.phase === 'racing' || this.phase === 'finished') this.#raceFrame(dt);
    const racing = this.phase === 'racing' || this.phase === 'finished';
    // read every frame, so presses before the start (or in the pause menu) don't count later
    const read = this.inMenu ? (this.input.read(dt), NO_INPUT) : this.input.read(dt);
    if (this.phase === 'countdown' || this.phase === 'racing') this.#startBoost(read);
    const player = racing && !this.player.ai ? read : NO_INPUT;
    for (const r of this.racers) {
      if (r.gone) continue;                  // online: its player left
      // past the line a car brakes to a stop (car.autoBrake) and steers itself along the track
      const driving = racing && r.state.finished === null;
      let input = r.ai && driving && !r.remote ? r.ai.drive(r.physics, r.state, dt, this.#others(r)) : NO_INPUT;
      if (r === this.player && !r.ai && driving) input = player;
      if (racing && !driving && !r.remote) input = this.#finishSteering(r, dt);
      if (r.effects.control) input = r.effects.control(input);      // remote controlled
      const recover = r.physics.tick(dt, input);
      // finished cars are put back too (upside down, stuck, fallen): the finish sets the driver's
      // +0x444 (0x14003fbb0), which lets the car tick's recoveries (0x140028f70) run again
      // (none while a ghost after being put back, but falling out of the world)
      if (recover && racing && !r.physics.crashed && (recover === 'fell' || !r.effects.ghost)) this.recover(r, recover);
    }
    this.net?.beforeStep(dt);        // online: the other browsers' cars where their states put them
    this.breakables?.update(dt);     // every car against the props it smashes this frame, the pieces flying
    this.dynamics?.update(dt);       // the level's script, triggers, motions, springs (level-dynamics.js)
    this.world.step(dt);
    for (const r of this.racers) {
      r.engine.update(dt);
      r.carFx.update(dt);
      r.audio?.update(dt);
    }
    if (this.floats) for (const r of this.racers) this.#water(r, dt, racing);
    if (racing) for (const r of this.racers) this.#progress(r, dt);
    // the drivers' animation (VuDriverEntity): steering, start, passes, contacts, hits, the finish;
    // on the grid the player's hands already follow the steering
    this.net?.afterStep(dt);         // online: this browser's cars' states to the others
    const order = this.#order();
    for (const r of this.racers) {
      const steering = r.remote ? r.netCar.steering
        : r === this.player && this.phase === 'countdown' && !r.ai ? read.steering : undefined;
      r.driverAnim?.update(dt, { phase: this.phase, order, steering });
    }
    // the player's power-up and ability buttons work under the autopilot too (for trying them out)
    if (this.phase !== 'intro') this.#powerUps(dt, racing, racing ? read : NO_INPUT);
  }

  /** The crates, the cars' power-up slots and abilities (the game's car tick: the slot, then the
   * effects), the AI's use of them, what flies and what lies about, and the HUD. */
  #powerUps(dt, racing, input) {
    const leader = Math.max(...this.racers.map((r) => r.state.s));
    if (racing) {
      const here = this.net ? this.racers.filter((r) => !r.remote && !r.gone) : this.racers;
      this.crates.update(dt, here, (crate, racer) => this.#takeCrate(crate, racer, leader));
    }
    for (const r of this.racers) {
      if (r.remote || r.gone) {
        r.effects.tick(dt);
        continue;
      }
      const pu = r.powerUps;
      const racingOn = racing && r.state.finished === null;
      const free = racingOn && !r.effects.disabled;
      const human = r === this.player;
      // one's own power-ups and ability are applied without an originator (0x14005ee20, 0x140044450)
      const effect = pu.tick(dt, human && input.powerUp, free);
      if (effect) r.effects.apply(effect, null);
      const ability = pu.tickAbility(dt, human && input.ability, free, human && free);
      if (ability) r.effects.apply(ability, null);
      // the gamepad's RB: spiked tyres, as if the Spiked Tires power-up had come out of a crate and
      // been used (online the others see them too)
      if (human && input.spikes && free) r.effects.apply('SpikedTires', null);
      if (racingOn) r.aiPowerUps?.update(dt);
      r.effects.tick(dt);
    }
    this.projectiles.tick(dt);
    this.drops.tick(dt);
    this.props.update(dt);
    if (this.player.state.finished === null) {
      this.powerUpHud.update(dt, this.player.powerUps.slot, this.player.powerUps.ability);
    }
  }

  /** The start boost (VuHumanDriver 0x1400451b0; the AI's 0x14003c560): the player's first press of
   * Power-Up in the countdown counts, if it comes between "Boostable" and "Start"; at "BoostPoint"
   * the boost comes with the throttle down. An AI boosts with a chance of its upgrades and skill. */
  #startBoost(read) {
    const b = this.startBoost;
    if (b.done) return;
    const t = this.phase === 'countdown' ? this.time : GO + (this.raceTime ?? 0);
    if (read.powerUp && !b.pressed) {
      b.pressed = true;
      b.armed = t >= BOOSTABLE && t < GO;
    }
    if (t < BOOST_POINT) return;
    b.done = true;
    if (b.armed && !this.player.ai && read.throttle > 0.5) this.player.effects.apply('BoostStart', null);
    const chance = Math.min(0.95, (3 * 0.25 + (this.rules.ai?.skill ?? 2) / 3) * 0.5);   // stage 3, the skill
    for (const r of this.racers) if (!r.player && !r.remote && Math.random() < chance) r.effects.apply('BoostStart', null);
  }

  /** A car took a crate (VuPowerUpEntity 0x1400b1430): the pop sound for the player; a power-up
   * if its slot is free and it hasn't just had one, with the collect effect on the car. */
  #takeCrate(crate, racer, leader) {
    if (racer === this.player) this.sounds?.play(crate.popSfx);
    if (crate.forceEffect) {
      racer.effects.apply(crate.forceEffect, null);
      this.net?.crate(crate, racer, false);
      return;
    }
    const pu = racer.powerUps;
    const got = pu.sinceLast >= this.rules.minPickupInterval && pu.award(crate.groups, leader - racer.state.s);
    if (got) {
      if (crate.collectPfx) this.pfx?.start(crate.collectPfx, { follow: attachment(racer, {}) });
      if (racer === this.player && crate.collectSfx) this.sounds?.play(crate.collectSfx);
    }
    this.net?.crate(crate, racer, got);          // online: gone in the other browsers too
  }

  /** The other racers as the AI sees them: { s, side, speed }. */
  #others(racer) {
    return this.racers.filter((r) => r !== racer && !r.gone).map((r) => r.state);
  }

  /** A car past the line (the player's too): VuDriverEntity's tick (0x14003ef00) steers it along
   * the track for the 5 s the finish gives it (driver +0x448), each frame halfway from its steering
   * to the aim's (#finishAim); then its steering stays as it was: by then the car faces the aim, so
   * it stays about straight and the car stands still. No throttle: the finish brakes it
   * (car.autoBrake). (The web AI's steering used before ended the 5 s still turning, and the held
   * steering spun the stopped car on the spot.) */
  #finishSteering(racer, dt) {
    const f = racer.finishSteer ??= { time: FINISH_STEER_TIME, steering: racer.physics.input?.steering ?? 0,
      out: { throttle: 0, steering: 0, slide: false } };
    if (f.time > 0 && dt > 0) {
      f.time -= dt;
      f.steering = (this.#finishAim(racer) + f.steering) * 0.5;
    }
    f.out.steering = f.steering;
    return f.out;
  }

  /** The finish's steering (0x14001b920 finds the aim, 0x14001c0f0 steers at it): the aim is on the
   * track 75 m ahead, down to 25 m the further the car is off the middle (from half the track's
   * half width out to its edge); the steering is clamp(-4 x cross(heading, to the aim)), the heading
   * the car's own (its velocity's while faster than 2.24 m/s on the ground; the game's ground test
   * there is a guess) turned on by a quarter second of its yaw. Game axes, horizontal. */
  #finishAim(racer) {
    const car = racer.physics;
    const line = this.track.line;
    const s = racer.state.s;
    const half = Math.max(line.widthAt(s) / 2, 0.1);
    const k = Math.min(1, Math.max(0, 2 * (Math.abs(racer.state.side ?? 0) / half - 0.5)));
    const aim = line.point(s + 75 * (1 - k) + 25 * k, 0, TMP_AIM);
    const ax = -aim.x - car.P[0];
    const ay = aim.z - car.P[1];
    const al = Math.hypot(ax, ay) || 1;
    let dx = car.Y[0];
    let dy = car.Y[1];
    const v2 = car.V[0] * car.V[0] + car.V[1] * car.V[1];
    if (v2 > 5 && car.contacts > 0) {
      const v = Math.sqrt(v2);
      dx = car.V[0] / v;
      dy = car.V[1] / v;
    }
    const a = car.W[2] * 0.25;
    const hx = Math.cos(a) * dx - Math.sin(a) * dy;
    const hy = Math.sin(a) * dx + Math.cos(a) * dy;
    return Math.max(-1, Math.min(1, (-4 * (hx * ay - ax * hy)) / al));
  }

  /** Where a car is on the track, the game's way (track-sectors.js: the sector of its section it is
   * in or nearest, its laps counted at the Finish gate), its s along the line (a shortcut counting
   * as the stretch it skips), and whether it is put back: out of bounds, the player's wrong way
   * (against its own sector, a shortcut's too), and for the web's AI, lost or turned round. The
   * game has no "too far from the line" rule: a car on a shortcut is on the track. */
  #progress(racer, dt) {
    const line = this.track.line;
    const state = racer.state;
    const before = state.s;
    const origin = racer.physics.pose(1, TMP_POSE).p;       // the car's origin, as the game tests it
    const progress = racer.progress;
    progress.plan = !!racer.ai && !racer.player && !racer.remote;   // an AI car's sector: its plan's
    let s = progress.update(origin, racer.physics.halfExtents[0]);
    // online, another browser's car put back there (or swapped): placed again by its s there
    if (racer.remote && racer.netCar?.s != null && Math.abs(racer.netCar.s - s) > RESEED) s = progress.reset(origin, racer.netCar.s).s;
    const P = racer.physics.P;
    const at = line.follow(TMP_V.set(-P[0], P[2], P[1]), s);
    state.s = s;
    state.side = at.side;
    state.off = progress.distance;           // metres outside its sector (0 on the track, shortcuts too)
    if (racer !== this.player) state.wrongWay = (state.s - before) / dt < -WRONG_WAY_SPEED ? (state.wrongWay ?? 0) + dt : 0;
    state.lost = racer !== this.player && progress.distance > OFF_TRACK ? (state.lost ?? 0) + dt : 0;
    // out of bounds (0x140194e40): the car's origin inside one of the level's boxes; put back
    // once it has been there for the box's Recover Time
    const box = this.#outOfBoundsBox(origin);
    state.outOfBounds = box ? (state.outOfBounds ?? 0) + dt : 0;
    if (state.finished === null && !racer.remote && state.s >= this.track.laps * line.length) {
      state.finished = this.raceTime;
      racer.physics.autoBrake = true;        // every car brakes to a stop past the line (its controls locked)
      this.net?.finished(racer, this.raceTime);
    }
    if (racer.remote) return;                // online: another browser puts that car back
    // the player's Wrong Way (the game's human driver only): the warning, and the car put back
    // after 2 s of it
    if (racer === this.player) {
      // the game's direction there: its sector's, gate to gate (driver +0x490), a shortcut's own
      const ww = this.wrongWay.update(dt, racer.physics, progress.sector?.dir ?? line.headingAt(state.s),
        { active: state.finished === null && !this.ragdolls?.of(racer) });
      this.warningsHud.update(dt, { wrongWay: ww.showing, outOfBounds: !!box && state.finished === null });
      if (ww.recover && state.finished === null && !racer.physics.crashed) this.recover(racer, 'wrong way');
    }
    if (racer.physics.crashed) return;           // a crash puts it back itself
    // past the line too: the finish lets the car tick's recoveries run again (driver +0x444)
    if (box && state.outOfBounds > box.recoverTime && !racer.effects.ghost) this.recover(racer, 'out of bounds');
    else if (state.finished !== null) return;  // the web-only safety nets: while racing
    else if (state.lost > OFF_TRACK_TIME) this.recover(racer, 'off the track');
    else if (state.wrongWay > this.recovery.wrongWayTime) this.recover(racer, 'wrong way');
  }

  /** The out-of-bounds box a point (game axes) is in, or null (0x1400afc60: inside when it is
   * within every half-extent along the box's own axes). */
  #outOfBoundsBox(p) {
    for (const b of this.outOfBounds) {
      const d = [p[0] - b.position[0], p[1] - b.position[1], p[2] - b.position[2]];
      if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > b.radius * b.radius) continue;
      let inside = true;
      for (let i = 0; i < 3 && inside; i++) {
        const a = b.axes[i];
        inside = Math.abs(d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) < b.half[i];
      }
      if (inside) return b;
    }
    return null;
  }

  /** The game's recovery (0x140025630): the car back on the AI's line where it got to (its
   * distance round the lap, a shortcut's own: 0x1401b9120 picks a sector it may be put back on,
   * a shortcut's when that one allows it and is nearest), facing along it, its effects ended, a
   * ghost for 3 s; its driver back in the seat. */
  recover(racer, reason) {
    if (racer.remote) {                      // online: its own browser puts it back; its effects end here too
      racer.effects.reset();
      this.ragdolls?.end(racer);
      return;
    }
    const line = this.track.line;
    const pick = line.sectors.recoveryPoint(racer.progress.gameDist, racer.physics.pose(1, TMP_POSE).p);
    this.#put(racer, pick.point, Math.atan2(-pick.dir[0], pick.dir[1]));
    racer.state.s = racer.progress.put(pick.sector, pick.f, racer.physics.pose(1, TMP_POSE).p, racer.state.s);
    racer.state.wrongWay = 0;
    racer.state.lost = 0;
    racer.state.outOfBounds = 0;
    racer.state.sunk = 0;
    racer.effects.reset();
    this.ragdolls?.end(racer);
    racer.aiPowerUps?.recovered();
    if (racer === this.player) this.chase.reset();
    racer.recovered = (racer.recovered ?? 0) + 1;
    racer.lastRecovery = reason;
    racer.warps = (racer.warps ?? 0) + 1;       // online: the others see it put here, not driven here
    this.net?.moved(racer);
  }

  // ---- what the power-ups ask of the race ------------------------------------------------------

  /** ExplosionDB `name` at `pos` (game axes), set off by `attacker`. */
  explode(name, pos, attacker) {
    this.projectiles.explode(name, pos, attacker);
    this.breakables?.explosion(pos, this.rules.explosions?.[name]);    // the props within its BreakableDist
  }

  /** A crash throws the driver out (VuDriverEntity's StartRagdoll). */
  crashDriver(racer) {
    this.ragdolls?.start(racer);
  }

  /** The camera, as a matrix in the game's axes, framed as the game's camera is: X right, Y the way
   * it looks, Z up. (A three.js camera looks down its -Z: turned into the game's axes as it is, its
   * Y would point backwards, and the splats drew behind the camera.) */
  cameraMatrix() {
    this.camera.updateMatrixWorld();
    const m = fromScene(this.camera.matrixWorld.elements, this.cameraOut ??= new Array(16));
    for (let i = 0; i < 3; i++) { m[i] = -m[i]; m[4 + i] = -m[4 + i]; }
    return m;
  }

  /** A car's middle (its box's; the centre of mass). */
  centreOf(racer) {
    return racer.physics.P;
  }

  /** What a car's camera sees ({ position, sees(p) }, game axes): the player's is the race's camera;
   * an AI's is its chase camera at rest behind it (CarDB Camera). */
  eyeOf(racer) {
    let camera = this.camera;
    if (racer !== this.player) {
      const car = racer.physics;
      const c = car.spec.camera;
      const pose = car.pose(1, TMP_POSE);
      const yaw = Math.atan2(car.Y[1], car.Y[0]);
      const pitch = -c.idealPitch * (Math.PI / 180);
      const target = [pose.p[0], pose.p[1], pose.p[2] + c.targetWorldZOffset];
      const eye = [target[0] - Math.cos(yaw) * Math.cos(pitch) * c.idealDistance,
        target[1] - Math.sin(yaw) * Math.cos(pitch) * c.idealDistance, target[2] + Math.sin(pitch) * c.idealDistance];
      camera = this.aiEye ??= new THREE.PerspectiveCamera(FOV, 1, 0.5, 1000);
      camera.aspect = this.camera.aspect;
      camera.updateProjectionMatrix();
      camera.position.set(-eye[0], eye[2], eye[1]);
      camera.lookAt(-target[0], target[2], target[1]);
      camera.updateMatrixWorld();
    } else camera.updateMatrixWorld();
    const position = [-camera.position.x, camera.position.z, camera.position.y];
    return {
      position,
      sees: (p) => {
        const v = TMP_EYE.set(-p[0], p[2], p[1]).project(camera);
        return v.z < 1 && v.z > -1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
      },
    };
  }

  /** The Alien's swap (0x14004d8c0): the two cars trade places, headings and motion, and where they
   * are in the race. */
  swap(a, b) {
    const pa = a.physics.pose(1, { p: [0, 0, 0], q: [0, 0, 0, 1] });
    const pb = b.physics.pose(1, { p: [0, 0, 0], q: [0, 0, 0, 1] });
    const [va, wa, vb, wb] = [[...a.physics.V], [...a.physics.W], [...b.physics.V], [...b.physics.W]];
    const centre = [...a.physics.current.p];
    const was = { s: a.state.s, side: a.state.side, off: a.state.off };
    a.physics.setPose(pb.p, pb.q, vb, wb);
    // online, another browser's car: that browser moves it where this one was (drawn there at once);
    // this browser's cars are put there, not driven there, for the others (their count of moves)
    if (b.remote) this.net?.swap(b, { p: pa.p, q: pa.q, v: va, w: wa, centre }, was);
    else b.physics.setPose(pa.p, pa.q, va, wa);
    for (const r of [a, b]) {
      if (r.remote || !this.net) continue;
      r.warps = (r.warps ?? 0) + 1;
      this.net.moved(r);
    }
    for (const key of ['s', 'side', 'off']) [a.state[key], b.state[key]] = [b.state[key], a.state[key]];
    // where each is on the track goes with the place (online, the other browser's car is placed
    // again from its s there)
    a.progress?.reset(pb.p, a.state.s);
    if (!b.remote) b.progress?.reset(pa.p, b.state.s);
    if (a === this.player || b === this.player) this.chase.reset();
  }

  /** The leading car still racing. */
  leader() {
    return this.#order().find((r) => r.state.finished === null) ?? null;
  }

  /** The Death Bat's quarry: the leader, if ahead of the shooter. */
  leaderAhead(shooter) {
    const order = this.#order();
    const leader = order.find((r) => r.state.finished === null);
    return leader && order.indexOf(leader) < order.indexOf(shooter) ? leader : null;
  }

  /** How bendy the line is just ahead of a car (0x1401b9c90): the turning over the next min(25 m,
   * 2.7 s at its speed), in radians a metre, times 100. */
  bendiness(racer) {
    const line = this.track.line;
    const length = Math.max(2.5, Math.min(25, racer.physics.speed * 2.7));
    let turn = 0;
    let heading = line.headingAt(racer.state.s);
    for (let d = 2.5; d <= length + 1e-6; d += 2.5) {
      const next = line.headingAt(racer.state.s + d);
      turn += Math.abs(Math.atan2(Math.sin(next - heading), Math.cos(next - heading)));
      heading = next;
    }
    return (turn / length) * 100;
  }

  #introFrame() {
    const shot = this.track.intro[this.shot];
    if (this.time >= shot.time) {
      if (this.shot + 1 < this.track.intro.length) this.#intro(this.shot + 1);
      else this.#countdown();
      return;
    }
    // along the keyframes (straight from one to the next), fading in and out at the ends
    const keys = shot.keys;
    let k = 0;
    while (k + 1 < keys.length && keys[k + 1].t <= this.time) k++;
    const a = keys[k];
    const b = keys[Math.min(k + 1, keys.length - 1)];
    const f = b.t > a.t ? THREE.MathUtils.clamp((this.time - a.t) / (b.t - a.t), 0, 1) : 0;
    this.camera.position.lerpVectors(a.position, b.position, f);
    TMP_LOOK.lerpVectors(a.look, b.look, f).normalize();
    this.camera.up.lerpVectors(a.up, b.up, f).normalize();
    this.camera.lookAt(TMP_TARGET.copy(this.camera.position).add(TMP_LOOK));
    const fade = shot.fade > 0 ? Math.min(this.time / shot.fade, (shot.time - this.time) / shot.fade, 1) : 1;
    this.hud.fade(1 - Math.max(0, fade));
  }

  #countdownFrame() {
    if (this.net) this.time = this.net.countdownTime() ?? this.time;
    const text = [...START].reverse().find(([t]) => this.time >= t)?.[1] ?? '';
    this.hud.countdown(text);
    this.#standings();
    if (this.time >= GO) {
      this.phase = 'racing';
      this.raceTime = 0;
      this.goShown = 0;
      this.#hold(false);
      for (const r of this.racers) r.physics.revving = false;
    }
  }

  #raceFrame(dt) {
    this.raceTime += dt;
    if (this.net) this.raceTime = (this.net.countdownTime() ?? GO + this.raceTime) - GO;
    if (this.goShown < GO_SHOWN) {
      this.goShown += dt;
      if (this.goShown >= GO_SHOWN) this.hud.countdown('');
    }
    this.#standings();
    if (this.net) this.#dnfCountdown();
    if (this.phase === 'racing' && this.player.state.finished !== null) {
      this.phase = 'finished';
      this.finishTime = 0;
      this.hud.finish(this.player.state.dnf ? 'DNF' : this.#place());
      this.powerUpHud.hide();                  // the post-game HUD has no buttons
      this.warningsHud.hide();
    }
    if (this.net) {                         // online: the results are the server's, when they come
      if (this.net.results && !this.resultsShown) {
        this.resultsShown = true;
        if (this.phase === 'racing') {        // not over the line yet: the race is over anyway
          this.phase = 'finished';
          this.player.physics.autoBrake = true;
          this.powerUpHud.hide();
          this.warningsHud.hide();
        }
        this.hud.playing(false);
        this.hud.dnfTimer(null);
        this.onFinish?.(this.net.outcome());
      }
      return;
    }
    if (this.phase === 'finished') {
      this.finishTime += dt;
      if (this.finishTime >= RESULTS_DELAY && !this.resultsShown) {
        this.resultsShown = true;
        this.hud.playing(false);
        this.onFinish?.(this.#results());
      }
    }
  }

  /** Online, once the first player is home: the game's split screen DNF timer (VuSplitScreenRaceGame
   * 0x1401706b0; ChampDB TimeLimit 20 s, the server's clock). While the player races, the seconds
   * left show as its Game Timer ("0:20" down to "0:01", HUD_SplitScreenButtons' GameTimer, placed
   * as the Elimination HUD's countdown); at 0 every car this browser drives that is still racing is
   * out: finished there, with no time (the server's results say DNF), braking to a stop as past
   * the line, and the player sees DNF where a place would spring in (HUD_PlaceFinish). */
  #dnfCountdown() {
    const left = this.net.dnfLeft();
    if (left === null) return;
    if (left <= 0) {
      for (const r of this.racers) {
        if (r.remote || r.gone || r.state.finished !== null) continue;
        r.state.finished = this.raceTime;
        r.state.dnf = true;
        r.physics.autoBrake = true;
      }
    }
    this.hud.dnfTimer(this.player.state.finished === null && !this.resultsShown ? Math.ceil(left) : null);
  }

  /** The order now: the finished by their times, then the rest by how far round they are. */
  /** The cars in the race's order (online, not those whose player left; the ones out of time, DNF,
   * by how far they got, as the server's results have them). */
  #order() {
    const home = (r) => (r.state.dnf ? null : r.state.finished);
    return this.racers.filter((r) => !r.gone).sort((a, b) => {
      const fa = home(a); const fb = home(b);
      if (fa !== null || fb !== null) return (fa ?? Infinity) - (fb ?? Infinity);
      return b.state.s - a.state.s;
    });
  }

  #place() {
    return this.#order().indexOf(this.player) + 1;
  }

  #standings() {
    const length = this.track.line.length;
    const lap = Math.min(this.track.laps, Math.max(1, Math.floor(this.player.state.s / length) + 1));
    const racers = this.racers.filter((r) => !r.gone);
    // a one-lap course that ends away from its start (racing-line.js finishS): the HUD's line runs
    // from the start to the finish line, not round the whole lap
    const toFinish = this.track.laps === 1 ? this.track.line.finishS : null;
    const share = (s) => (toFinish ? Math.min(1, Math.max(0, s / toFinish)) : ((s % length) + length) % length / length);
    this.hud.update(this.#place(), racers.length, lap, this.track.laps,
      racers.map((r) => ({ racer: r, lapShare: share(r.state.s), lap: Math.floor(r.state.s / length),
        crash: r.physics.crashed ? r.effects?.crashTime ?? 0 : 0 })));
  }

  /** The finishing order and times. Cars still racing when the results come up are given the
   * time they would take at the average speed they have kept so far. */
  #results() {
    const goal = this.track.laps * this.track.line.length;
    const rows = this.racers.map((r) => {
      let time = r.state.finished;
      if (time === null) {
        const average = Math.max(5, r.state.s / Math.max(this.raceTime, 1));
        time = this.raceTime + Math.max(0, goal - r.state.s) / average;
      }
      return { driver: r.driver, car: r.car, time, player: r.player };
    }).sort((a, b) => a.time - b.time);
    return { rows, place: rows.findIndex((r) => r.player) + 1, track: this.choice.track };
  }

  setWater(options) {
    this.track?.setWater(options);
  }

  /** Lets go of the track and cars (the GPU's copies too) and the physics. */
  dispose() {
    this.phase = 'loading';
    if (this.paused) muteCars(false);
    this.hud.element.classList.remove('is-paused');
    this.net?.dispose();
    clearInterval(this.hiddenTimer);
    if (this.onVisibility) document.removeEventListener('visibilitychange', this.onVisibility);
    this.onVisibility = null;
    this.nameTags?.dispose();
    this.nameTags = null;
    this.netPanel?.dispose();
    this.netPanel = null;
    this.input?.dispose();
    for (const r of this.racers ?? []) {
      r.effects?.dispose();
      r.driverAnim?.dispose();
      r.carFx?.dispose();
      r.audio?.dispose();
    }
    this.projectiles?.dispose();
    this.drops?.dispose();
    this.breakables?.dispose();
    this.dynamics?.dispose();
    this.glow?.dispose();
    this.grade?.dispose();
    this.props?.dispose();
    this.ragdolls?.dispose();
    this.crates?.dispose();
    this.wheelFx?.dispose();
    this.shadows?.dispose();
    for (const m of this.warmKept ?? []) m.dispose();
    this.warmKept = null;
    this.pfx?.dispose();
    this.sounds?.stopAll();
    this.powerUpHud?.hide();
    this.warningsHud?.hide();
    this.world?.dispose();
    this.track?.scene.traverse((node) => {
      if (!node.isMesh) return;
      node.geometry?.dispose();
      for (const m of [node.material].flat()) {
        for (const key of ['map', 'emissiveMap', 'normalMap']) m[key]?.dispose?.();
        m.dispose?.();
      }
    });
    this.hud.playing(false);
    this.hud.intro(false);
    this.hud.hide();
  }
}

/** For measuring: localStorage 'bbr.perf' = {"batch": false, "warm": false} turns the scenery's
 * merging and the warm-up off (both on without it). */
function perfOptions() {
  try {
    return JSON.parse(localStorage.getItem('bbr.perf')) ?? {};
  } catch {
    return {};
  }
}

/** A car's paint from an online grid entry: the paint itself, or its id among the game's named
 * paints, the car's own and the drivers' own (the AI racers wear their driver's). */
function paintOf(garage, car, driver, paint, ai) {
  if (paint && typeof paint === 'object') return paint;
  return garage.paints.find((p) => p.id === paint)
    ?? (car.paint?.id === paint ? car.paint : null)
    ?? garage.drivers.map((d) => d.aiPaint).find((p) => p && p.id === paint)
    ?? (ai ? driver.aiPaint : null)
    ?? car.paint;
}

/** The scene's axes to the game's. */
function sceneToGame(v) {
  return [-v.x, v.z, v.y];
}

function gameToSceneVector(p) {
  return new THREE.Vector3(-p[0], p[2], p[1]);
}

const NO_INPUT = { throttle: 0, steering: 0, slide: false };
const TMP_SIZE = new THREE.Vector2();
const TMP_LOOK = new THREE.Vector3();
const TMP_TARGET = new THREE.Vector3();
const TMP_V = new THREE.Vector3();
const TMP_AIM = new THREE.Vector3();
const TMP_POSE = { p: [0, 0, 0], q: [0, 0, 0, 1] };
const TMP_EYE = new THREE.Vector3();
