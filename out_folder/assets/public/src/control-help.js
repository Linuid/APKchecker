// The Gamepad and Keyboard controls screens, like the game's (its Screens/Controls_Gamepad and
// Controls_Keyboard): which button does what in a race, over the darkened scene, with the settings
// that go with them. As in the game the drawing and the words fade in and out (their Fade
// transitions) while the check boxes simply appear, and with Auto-Accelerate on, Accelerate reads
// "(Not Used)".
import * as controls from './control-settings.js';
import { CheckBox } from './controls.js';
import { MenuScreen } from './menu-screen.js';
import { Transition } from './transition.js';

export class DeviceControlsScreen extends MenuScreen {
  /** boxes: the check boxes left to right, { name, key } with key a control setting; first: the
   * one focused when the screen opens; autoThrottle: the setting behind "(Not Used)". */
  constructor(element, input, { boxes, first, autoThrottle }) {
    super(element, input);
    for (const part of element.querySelectorAll('.screen-darken, .controls-help__fades')) {
      this.transitions.push(new Transition(part, { type: 'Fade' }));
    }
    const canUse = () => this.active && !this.busy;
    boxes.forEach(({ name, key }, i) => {
      const box = new CheckBox(element.querySelector(`[data-part="${name}"]`), {
        get: () => controls.get(key),
        set: (on) => {
          controls.set(key, on);
          this.#throttle();
        },
        canUse,
      });
      const nav = {};
      if (i > 0) nav.left = boxes[i - 1].name;
      if (i < boxes.length - 1) nav.right = boxes[i + 1].name;
      this.add(name, box.element, { control: box, nav });
    });
    this.first = first;
    this.autoThrottle = autoThrottle;
  }

  sync() {
    super.sync();
    this.#throttle();
  }

  #throttle() {
    const auto = controls.get(this.autoThrottle);
    this.element.querySelector('[data-part="throttle"]').hidden = auto;
    this.element.querySelector('[data-part="throttle-off"]').hidden = !auto;
  }
}
