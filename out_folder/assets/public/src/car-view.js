// The car select's 3D car, as the game's VuCarDriverConfigEntity draws it (read from its code):
// - The car turns on the spot at the Car Rotation Rate, pi/4 radians a second (a turn every 8 s),
//   starting with its back to the camera each time the screen opens.
// - It's drawn inside the panel with a camera of its own: from the middle of the car's body,
//   3 m back and 1 m up (Camera Offset (0, -3, 1)), looking at it, with the game's vertical field
//   of view (ConstantDB Camera/VerticalFOV, 70 degrees) across the panel and the front end's near
//   and far distances.
// - The car sits its UI Z Offset (CarDB) above its origin; the driver sits at its Driver Offset
//   in the game's seated pose (Character/DriverA/Driving_Idle), fading in and out at the Car Fade
//   Rate (2 a second): the game hides the driver while the car is being chosen.
// - Lit and reflecting like the front end: its lights and sky cube map (title.json).
// The models load when first shown; the others follow one by one in the background.
import * as THREE from 'three';
import { GarageModels, gameToScene } from './garage-models.js';
import { setOpacity, setPaint, setSky, skyUniforms } from './vu-material.js';

export class CarView {
  /** garage: ui/garage.json. */
  constructor(canvas, garage) {
    this.canvas = canvas;
    this.garage = garage;
    this.view = garage.view;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the game's colours, as they are
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.view.fov, this.view.rect[2] / this.view.rect[3], this.view.near, this.view.far);
    this.turntable = new THREE.Group();
    this.scene.add(this.turntable);
    this.sky = skyUniforms();
    this.models = new GarageModels(garage, this.sky);
    this.mixers = new Map();        // driver model -> its animation mixer (Driving_Idle)
    this.car = null;                // { data, model } on the turntable
    this.driver = null;             // { data, model } in the car
    this.paint = null;
    this.angle = 0;
    this.driverAlpha = 0;
    this.driverTarget = 0;
    this.displayScale = 1;
    this.running = false;
    this.want = { car: null, driver: null };   // the latest asked for (loads can finish out of order)
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** The front end's light and sky: title.json's lights and the sky cube map. */
  setSky(lights, cube) {
    setSky(this.sky, lights, cube);
  }

  /** Resolution (the game's display scale), as for the scene. */
  setDisplayScale(scale) {
    this.displayScale = scale;
    this.resize();
  }

  /** The screen opens: the car starts turning from where the game starts it. */
  start() {
    this.angle = 0;
    this.last = performance.now();
    if (this.running) return;
    this.running = true;
    const frame = (now) => {
      if (!this.running) return;
      this.#tick(Math.min((now - this.last) / 1000, 0.1));
      this.last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  stop() {
    this.running = false;
  }

  /** Put this car (a garage.json car) on the turntable; its paint stays the one chosen. */
  async showCar(data) {
    this.want.car = data;
    const model = await this.models.model(data.file).catch((error) => console.warn(error));
    if (this.want.car !== data || !model) return;
    if (this.car) this.turntable.remove(this.car.model.root);
    this.car = { data, model };
    const root = model.root;
    root.position.set(0, data.uiZOffset, 0);            // the game's Z up is this Y up
    this.turntable.add(root);
    const [min, max] = [data.bounds.min, data.bounds.max];
    const middle = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const [ox, oy, oz] = this.view.cameraOffset;
    const target = gameToScene(middle);
    this.camera.position.copy(target).add(gameToScene([ox, oy, oz]));
    this.camera.lookAt(target);
    if (this.paint) this.#paintCar();
    this.#seatDriver();
  }

  /** Seat this driver (a garage.json driver) in the car. */
  async showDriver(data) {
    this.want.driver = data;
    const model = await this.models.model(data.file).catch((error) => console.warn(error));
    if (this.want.driver !== data || !model) return;
    if (!this.mixers.has(model)) {
      // only the seated pose, looping: the driver files also hold the race's clips (steering, start,
      // win, dance...), and all of them at once blend the hands off the wheel
      const mixer = new THREE.AnimationMixer(model.root);
      const idle = model.clips.find((c) => c.name === 'Driving_Idle') ?? model.clips[0];
      if (idle) mixer.clipAction(idle).play();
      this.mixers.set(model, mixer);
    }
    this.driver?.model.root.removeFromParent();
    this.driver = { data, model };
    this.#seatDriver();
    this.#fadeDriver();
  }

  /** Paint the car: a garage.json paint (colours and decal). */
  async showPaint(paint) {
    this.paint = paint;
    await this.models.decal(paint.decal);
    if (this.paint === paint) this.#paintCar();
  }

  /** Whether the driver shows (the driver and paint steps) or not (the car step). */
  showDriverSeat(visible, straightAway = false) {
    this.driverTarget = visible ? 1 : 0;
    if (straightAway) this.driverAlpha = this.driverTarget;
    this.#fadeDriver();
  }

  /** Loads the models the player may look at next, one at a time, after the ones shown. */
  preload(files) {
    let chain = Promise.resolve();
    for (const file of files) chain = chain.then(() => this.models.model(file).catch(() => {}));
  }

  #seatDriver() {
    if (!this.driver || !this.car) return;
    const seat = gameToScene(this.car.data.driverOffset);
    this.driver.model.root.position.copy(seat);
    this.car.model.root.add(this.driver.model.root);
  }

  #paintCar() {
    if (!this.car || !this.paint) return;
    const decal = this.models.decalTextures.get(this.paint.decal) ?? null;
    for (const m of this.car.model.paints) setPaint(m, this.paint, decal);
  }

  #fadeDriver() {
    if (!this.driver) return;
    this.driver.model.root.visible = this.driverAlpha > 0;
    for (const m of this.driver.model.materials) setOpacity(m, this.driverAlpha);
  }

  #tick(dt) {
    // the game's turn: on by the rate, kept within -pi .. pi
    const turn = this.angle + dt * this.view.turnRate + Math.PI;
    this.angle = turn - Math.floor(turn / (2 * Math.PI)) * 2 * Math.PI - Math.PI;
    this.turntable.rotation.y = this.angle;
    if (this.driverAlpha !== this.driverTarget) {
      const step = dt * this.view.fadeRate;
      this.driverAlpha = this.driverTarget > this.driverAlpha
        ? Math.min(this.driverAlpha + step, this.driverTarget)
        : Math.max(this.driverAlpha - step, this.driverTarget);
      this.#fadeDriver();
    }
    this.sky.uTime.value += dt;
    if (this.driver) this.mixers.get(this.driver.model)?.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * this.displayScale);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
