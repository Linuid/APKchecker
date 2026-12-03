// The player's driving controls, mapped as the game's PC version maps them (InputDB) and read the
// way its human driver reads them (VuHumanDriver):
// - Keyboard: Up throttle, Down brake (and reverse), Left / Right steer, Space or Z power-up,
//   A the driver's ability.
// - Gamepad (the browser's standard mapping): right trigger throttle, left trigger or B brake,
//   left stick or d-pad steer, A power-up, Y ability; and this remake's own: RB puts spiked tyres
//   on the car (the Spiked Tires power-up, as if it came out of a crate and was used).
// - Auto-accelerate (the Controls settings: on for the keyboard, off for gamepads, as the game
//   starts): the throttle is always full and the brake counts double, so it slows and reverses.
// - Power slide: a quick tap of the brake (pressed and let go within half a second) while steering
//   hard at speed.
// - Power-up, ability and spiked tyres act once per press (the game asks its input manager whether
//   the button went down this frame).
// The steering eases in and out as the game's input manager eases it (InputDB Steering: SmoothTime
// 0.2 s, a critically damped spring).
// - Touch screen (the game's mobile control methods Tilt, Touch A and Touch B; VuHumanDriver
//   0x140044450): the touch HUD's controls (touch-controls.js) as the Controls setting TouchMethod
//   says; with Tilt the device's lean steers (tilt.js, not eased; with no tilt sensor Touch A, as the
//   game does). The car always accelerates by itself and the brake counts double; the power slide is
//   the same quick tap of the brake. The touch HUD is the device as soon as the screen is touched
//   in a race (and from the start on a phone); a key or the gamepad takes over again, as the
//   game's control method changes with the device last used.
import { get as setting } from '../control-settings.js';
import { touchFirst } from '../device.js';
import { tilt } from '../tilt.js';
import { TouchControls } from '../touch-controls.js';
import { smoothCD } from './smooth.js';

const KEYS = {
  ArrowUp: 'throttle', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right',
  ' ': 'powerUp', z: 'powerUp', Z: 'powerUp', a: 'ability', A: 'ability',
};
const PRESSES = new Set(['powerUp', 'ability', 'spikes']);    // buttons that act once per press
const PAD_BUTTONS = { powerUp: 0, ability: 3, spikes: 5 };     // standard mapping: A, Y, RB
const DEAD_ZONE = 0.2;           // of the stick
const TAP = 0.5;                 // seconds: the longest press that counts as a power slide tap
const STEERING_SMOOTH_TIME = 0.2;    // InputDB Axes/Steering SmoothTime
const CAMERA_TILT = 10 * (Math.PI / 180);   // ConstantDB HumanDriver GamePadCameraTilt (chase-camera.js)

let lastDevice = null;               // the device used last, kept from race to race

export class DriveInput {
  constructor() {
    this.held = new Set();
    this.pressed = new Set();       // buttons that went down since the last read
    this.padHeld = {};              // the gamepad's buttons last read, for their presses
    this.device = lastDevice ?? (touchFirst ? 'touch' : 'keyboard');
    // the touch HUD (its pause button: the game's command path, as Start or Esc)
    const layer = document.querySelector('#race-hud .touch-hud');
    this.touch = layer && new TouchControls(layer, () => {
      window.bbr?.input?.dispatchEvent(new CustomEvent('command', { detail: 'pause' }));
    });
    this.zeroed = false;            // the tilt's straight ahead taken (as the race starts)
    this.cameraSteering = null;     // Tilt: the camera's lean, as a steering (else null)
    this.onTouch = (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      if (this.device !== 'touch') tilt.askPermission();
      this.#use('touch');
    };
    addEventListener('pointerdown', this.onTouch, { capture: true, passive: true });
    if (this.touch && (touchFirst || navigator.maxTouchPoints > 0)) tilt.start();
    this.slideHeld = false;
    this.slideTime = 0;
    this.steering = { value: 0, velocity: 0 };
    this.onKey = (e) => {
      const control = KEYS[e.key];
      if (!control || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if (e.type === 'keydown') {
        if (PRESSES.has(control) && !e.repeat) this.pressed.add(control);
        this.held.add(control);
      } else this.held.delete(control);
      this.#use('keyboard');
    };
    this.onBlur = () => this.held.clear();
    addEventListener('keydown', this.onKey);
    addEventListener('keyup', this.onKey);
    addEventListener('blur', this.onBlur);
  }

  /** The controls now: { throttle -1..1 (brake below 0), steering -1..1 (+ right), slide,
   * powerUp, ability, spikes (pressed since the last read) }. */
  read(dt) {
    const key = (name) => (this.held.has(name) ? 1 : 0);
    let steer = key('right') - key('left');
    let throttle = key('throttle');
    let brake = key('brake');
    const pad = this.#pad();
    if (pad) {
      const button = (i) => pad.buttons[i]?.value ?? 0;
      let x = pad.axes[0] ?? 0;
      x = Math.abs(x) < DEAD_ZONE ? 0 : (x - Math.sign(x) * DEAD_ZONE) / (1 - DEAD_ZONE);
      const padSteer = x + (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);
      const padThrottle = button(7);
      const padBrake = Math.max(button(6), pad.buttons[1]?.pressed ? 1 : 0);
      if (padSteer || padThrottle > 0.05 || padBrake > 0.05) this.#use('gamepad');
      for (const [control, i] of Object.entries(PAD_BUTTONS)) {
        const down = !!pad.buttons[i]?.pressed;
        if (down && !this.padHeld[control]) {
          this.pressed.add(control);
          this.#use('gamepad');
        }
        this.padHeld[control] = down;
      }
      if (this.device === 'gamepad') {
        steer = padSteer;
        throttle = padThrottle;
        brake = padBrake;
      }
    }
    // the touch screen: the HUD's controls, or the device's lean with Tilt
    let tiltSteer = null;
    const touching = this.device === 'touch';
    const method = this.#touchMethod();
    this.touch?.show(touching, method);
    const touch = this.touch?.read();
    if (touching && touch) {
      if (this.touch.isVisible && !this.zeroed) {
        this.zeroed = true;
        tilt.zero();                 // the race starts: the way the phone is held is straight ahead
      }
      if (method === 'tilt') tiltSteer = tilt.steering(setting('steeringSensitivity'));
      else steer = touch.right - touch.left;
      // the game leans the camera by the device's own lean with Tilt (clamped to the extent), not
      // by GamePadCameraTilt x the steering: as a steering for the chase camera's 10 degrees
      this.cameraSteering = method === 'tilt' ? tilt.cameraAngle(setting('steeringSensitivity')) / CAMERA_TILT : null;
      throttle = 0;
      brake = touch.brake;
      if (touch.powerUp) this.pressed.add('powerUp');
      if (touch.ability) this.pressed.add('ability');
    } else {
      this.cameraSteering = null;
    }
    // with a touch screen the car always accelerates by itself (the game's touch and tilt methods)
    const auto = touching || setting(this.device === 'gamepad' ? 'autoThrottleGamePad' : 'autoThrottleKeyboard');
    if (auto) {
      throttle = 1;
      brake *= 2;
    }
    // the power slide tap
    const slideDown = brake > 0.5;
    let slide = false;
    if (!this.slideHeld) {
      if (slideDown) { this.slideHeld = true; this.slideTime = 0; }
    } else if (!slideDown) {
      this.slideHeld = false;
      slide = this.slideTime < TAP;
    } else this.slideTime += dt;
    let steering;
    if (tiltSteer === null) steering = smoothCD(this.steering, Math.max(-1, Math.min(1, steer)), dt, 2 / STEERING_SMOOTH_TIME);
    else {                           // the lean as it is (the eased value follows, for a switch)
      steering = tiltSteer;
      this.steering.value = tiltSteer;
      this.steering.velocity = 0;
    }
    const powerUp = this.pressed.has('powerUp');
    const ability = this.pressed.has('ability');
    const spikes = this.pressed.has('spikes');
    this.pressed.clear();
    return {
      throttle: Math.max(-1, Math.min(1, throttle - brake)),
      steering: Math.max(-1, Math.min(1, steering)),
      slide,
      powerUp,
      ability,
      spikes,
    };
  }

  #pad() {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (pad?.connected && pad.mapping === 'standard') return pad;
    }
    return null;
  }

  /** The device in use: 'keyboard', 'gamepad' or 'touch' (kept for the next race). */
  #use(device) {
    this.device = device;
    lastDevice = device;
  }

  /** The Controls setting TouchMethod; Tilt on a device with no tilt sensor is Touch A, as the
   * game's settings manager has it (0x140143030). */
  #touchMethod() {
    const method = setting('touchMethod');
    return method === 'tilt' && tilt.available === false ? 'touchA' : method;
  }

  dispose() {
    removeEventListener('keydown', this.onKey);
    removeEventListener('keyup', this.onKey);
    removeEventListener('blur', this.onBlur);
    removeEventListener('pointerdown', this.onTouch, { capture: true });
    this.touch?.dispose();
  }
}
