// What the game's settings screens share (read from its screen data and code):
// - Back in the top-left corner is already there when the screen opens (its "Manual In") and
//   springs away when the screen closes; B, Esc or a click on it goes back with UI/Back.
// - One part has the focus. Up, down, left and right move it along the links the screen sets
//   (UI/Navigate), unless the focused control uses left and right itself (sliders, switches).
// - Parts with a transition come in when the screen opens and go out when it closes; the
//   screen is gone once they have finished. Everything else simply appears and disappears.
import { pressable, tap } from './game-button.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const BACK = { type: 'OffsetBounce', frequency: 3, damping: 0.6, offset: [-200, 0] };

export class MenuScreen {
  constructor(element, input) {
    this.element = element;
    this.input = input;
    this.onBack = null;
    this.back = element.querySelector('.back-button');
    this.backTransition = this.back && new Transition(this.back, BACK);
    this.transitions = [];        // the other parts that come in and go out
    this.items = new Map();       // the parts that take the focus, by name
    this.first = null;            // the part focused when the screen opens
    this.focused = null;
    this.active = false;
    this.busy = false;
    if (this.back) pressable(this.back, () => this.leave(), () => this.active && !this.busy);
  }

  /** A part that takes the focus. nav: { up, down, left, right } -> the name of another part,
   * or a function returning one; control: a Slider, CheckBox or SwitchBox; press: what a
   * click or confirm does; enabled: whether it can have the focus now. */
  add(name, element, { nav = {}, control = null, press = null, enabled = () => true } = {}) {
    const item = { name, element, nav, control, press, enabled };
    this.items.set(name, item);
    this.first ??= name;
    element.addEventListener('pointermove', () => {
      if (this.input.device === 'pointer' && this.active && item.enabled()) this.#move(name);
    });
    if (press) pressable(element, () => this.#press(item), () => this.ready());
    return item;
  }

  /** Can take input: open, not closing, and its parts have come in. */
  ready() {
    return this.active && !this.busy && this.transitions.every((t) => t.state === 'shown');
  }

  enter() {
    this.element.hidden = false;
    this.#setActive(true);
    this.backTransition?.set(true);
    for (const t of this.transitions) {
      t.set(false);
      t.in();
    }
    this.sync();
    this.select(this.first);
  }

  /** Show every control's setting as it is now. */
  sync() {
    for (const item of this.items.values()) item.control?.sync();
  }

  /** Back: the screen goes out with UI/Back, then the one before it returns. */
  async leave(sound = 'back') {
    if (!this.active || this.busy) return;
    play(sound);
    await this.close();
    this.onBack?.();
  }

  /** Everything goes out, then the screen is gone. */
  async close() {
    this.busy = true;
    this.#setActive(false);
    await Promise.all([this.backTransition?.out(), ...this.transitions.map((t) => t.out()), this.goOut()]);
    this.element.hidden = true;
    this.busy = false;
  }

  /** Whatever else a screen sends away when it closes (e.g. a card list): a promise, or nothing. */
  goOut() {
    return null;
  }

  /** Another screen: UI/Select, this one goes out, then `next` opens it. */
  async open(next) {
    play('select');
    await this.close();
    next?.();
  }

  select(name) {
    this.focused = name;
    for (const item of this.items.values()) item.element.classList.toggle('is-selected', item.name === name);
    if (this.input.device !== 'pointer') this.items.get(name)?.element.focus({ preventScroll: true });
  }

  command(command) {
    if (!this.active || this.busy) return;
    const item = this.items.get(this.focused);
    if (command === 'back') {
      this.leave();
      return;
    }
    if (!item) return;
    const control = item.control;
    if ((command === 'left' || command === 'right') && control?.[command] && control.enabled !== false) {
      control[command]();
    } else if (command === 'confirm') {
      if (item.press) {
        if (this.ready()) tap(item.element, () => this.#press(item));
      } else {
        control?.confirm?.();
      }
    } else {
      const next = item.nav[command];
      const target = typeof next === 'function' ? next() : next;
      if (target) this.#move(target);
    }
  }

  #move(name) {
    if (name === this.focused || !this.items.get(name)?.enabled()) return;
    this.select(name);
    play('navigate');
  }

  #press(item) {
    if (this.ready()) item.press();
  }

  #setActive(active) {
    this.active = active;
    this.element.classList.toggle('is-inactive', !active);
  }
}
