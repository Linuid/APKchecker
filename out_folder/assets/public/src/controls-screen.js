// The Controls screen, like the game's (its Screens/Controls): View Gamepad and View Keyboard side by
// side. As in the game a button reads "Gamepad Not Found" / "Keyboard Not Found" when there is none
// (checked again each time it gets the focus); pressing it then plays UI/Alert and says how to
// connect one. Otherwise it opens that device's controls.
// On a touch screen it has the game's touch and tilt part too (its mobile versions'), with View
// Gamepad and View Keyboard moved down to the bottom where the game has them:
// - the control method switch at the top (Tilt, Touch A, Touch B: VuTouchMethodSettingsEntity, its
//   Prev / Next stopping at the ends, 0x1401430b0 / 0x140143030; without a tilt sensor Tilt can't be
//   chosen and reads Touch A, as the game's SysCaps check has it),
// - the tablet (UI/Tutorial/Tablet) with what the method does drawn on it (Elements_Tilt,
//   Elements_TouchA, Elements_TouchB: shown for the method chosen),
// - Camera Tilt (VuCameraTiltSettingsEntity) and Steering Sensitivity (VuSteeringSensitivity-
//   SettingsEntity: ten bars, only working with Tilt, 0x14013f800).
// The links between them are the game's: the switch, Camera Tilt, Steering Sensitivity (with Tilt),
// then the two buttons.
import * as controls from './control-settings.js';
import { CheckBox, Slider, SwitchBox } from './controls.js';
import { hasTouch } from './device.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { tilt } from './tilt.js';

const DEVICES = {
  gamepad: {
    found: 'View Gamepad',
    missing: 'Gamepad Not Found',
    help: 'Try navigating the menus with your L-Stick or D-Pad to activate Gamepad input.  If that '
      + "doesn't work, exit game and verify that your gamepad is connected to your device.",
  },
  keyboard: {
    found: 'View Keyboard',
    missing: 'Keyboard Not Found',
    help: 'Try navigating the menus with your Keyboard to activate Keyboard input.  If that '
      + "doesn't work, exit game and verify that your Keyboard is connected to your device.",
  },
};
// the method switch's names (strings Control_Method_Tilt / _TouchA / _TouchB)
const METHOD_NAMES = ['Tilt', 'Touch A', 'Touch B'];
// Steering Sensitivity's bars: Bar Dst Rect (40, 15, 35 x 60) from its position, 41 apart, in its
// 445-wide frame 20 to the right of it
const SENSITIVITY_BARS = { x: 20, y: 15, width: 35, height: 60, step: 41 };

export class ControlsScreen extends MenuScreen {
  constructor(element, input, messageBox) {
    super(element, input);
    this.messageBox = messageBox;
    this.onGamepad = null;
    this.onKeyboard = null;
    this.touch = hasTouch();
    const tiltOn = () => this.#method() === 'tilt';
    this.add('gamepad', element.querySelector('[data-action="gamepad"]'), {
      nav: { right: 'keyboard', up: () => (this.touch ? (tiltOn() ? 'sensitivity' : 'cameraTilt') : null) },
      press: () => this.#view('gamepad'),
    });
    this.add('keyboard', element.querySelector('[data-action="keyboard"]'), {
      nav: { left: 'gamepad', up: () => (this.touch ? (tiltOn() ? 'sensitivity' : 'cameraTilt') : null) },
      press: () => this.#view('keyboard'),
    });
    input.addEventListener('padconnected', () => this.#label());
    input.addEventListener('paddisconnected', () => this.#label());
    if (this.touch) this.#touchPart(element, tiltOn);
  }

  enter() {
    this.#label();
    super.enter();
  }

  sync() {
    if (this.methodSwitch) {
      this.methodSwitch.min = tilt.available === false ? 1 : 0;
      this.#showMethod();
    }
    super.sync();
  }

  select(name) {
    super.select(name);
    this.#label();
  }

  /** The touch and tilt part, on a touch screen. */
  #touchPart(element, tiltOn) {
    tilt.start();                          // to know whether there is a tilt sensor
    const part = (name) => element.querySelector(`[data-part="${name}"]`);
    element.querySelector('.controls-touch').hidden = false;
    for (const name of ['gamepad', 'keyboard']) element.querySelector(`[data-action="${name}"]`).style.setProperty('--y', '660');
    const canUse = () => this.active && !this.busy;
    this.methodSwitch = new SwitchBox(part('touchMethod'), {
      get: () => controls.TOUCH_METHODS.indexOf(this.#method()),
      set: (i) => {
        controls.set('touchMethod', controls.TOUCH_METHODS[i]);
        this.#showMethod();
      },
      min: 0,
      max: 2,
      labels: METHOD_NAMES,
      canUse,
    });
    const cameraTilt = new CheckBox(part('cameraTilt'), {
      get: () => controls.get('cameraTilt'),
      set: (on) => controls.set('cameraTilt', on),
      canUse,
    });
    this.sensitivity = new Slider(part('sensitivity'), {
      get: () => controls.get('steeringSensitivity'),
      set: (value) => controls.set('steeringSensitivity', value),
      bar: SENSITIVITY_BARS,
      width: 445,
      canUse: () => canUse() && tiltOn(),
    });
    this.add('touchMethod', this.methodSwitch.element, { control: this.methodSwitch, nav: { down: 'cameraTilt' } });
    this.add('cameraTilt', cameraTilt.element, {
      control: cameraTilt,
      nav: { up: 'touchMethod', down: () => (tiltOn() ? 'sensitivity' : 'gamepad') },
    });
    this.add('sensitivity', this.sensitivity.element, {
      control: this.sensitivity,
      nav: { up: 'cameraTilt', down: 'gamepad' },
      enabled: tiltOn,
    });
    this.first = 'touchMethod';               // the game focuses the switch first
  }

  /** The method as it works on this device: Tilt without a tilt sensor is Touch A. */
  #method() {
    const method = controls.get('touchMethod');
    return method === 'tilt' && tilt.available === false ? 'touchA' : method;
  }

  /** The tablet shows the method chosen; Steering Sensitivity works with Tilt only. */
  #showMethod() {
    const method = this.#method();
    this.element.querySelector('.controls-tablet').dataset.method = method;
    this.sensitivity.setEnabled(method === 'tilt');
    this.methodSwitch.sync();
  }

  /** A browser only lists a gamepad once one of its buttons has been pressed, as the help says. */
  #found(device) {
    if (device === 'gamepad') return [...(navigator.getGamepads?.() ?? [])].some(Boolean);
    return this.input.device === 'keyboard' || matchMedia('(any-pointer: fine)').matches;   // not a phone
  }

  #label() {
    for (const device of Object.keys(DEVICES)) {
      const label = this.element.querySelector(`[data-action="${device}"] .game-button__label`);
      label.textContent = this.#found(device) ? DEVICES[device].found : DEVICES[device].missing;
    }
  }

  #view(device) {
    this.#label();
    if (this.#found(device)) {
      this.open(device === 'gamepad' ? this.onGamepad : this.onKeyboard);
    } else {
      play('alert');
      this.messageBox.open({ title: DEVICES[device].missing, text: DEVICES[device].help });
    }
  }
}
