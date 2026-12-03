// A question in the game's message box (MessageBox_SimpleA's panel, heading and text) with two
// of its buttons instead of OK: No on the left and Yes where OK stands. Like the message box it
// pops open on the Boing spring over the blurred screen and the buttons pop in 0.2 s later, Yes
// with the focus; left and right move between them, A (or Enter) presses the one focused, B (or
// Esc) is No. The screen that asked sends it its commands while it is open.
import { pressable, tap } from '../game-button.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BUTTON_DELAY = 200;     // ms: the game's Delay01 before the buttons appear

export class ConfirmBox {
  constructor(element, input) {
    this.element = element;
    this.input = input;
    this.heading = element.querySelector('.message-box__heading');
    this.body = element.querySelector('.message-box__body');
    this.yes = element.querySelector('[data-answer="yes"]');
    this.no = element.querySelector('[data-answer="no"]');
    this.panel = new Transition(element.querySelector('.message-box__window'), { type: 'Boing', frequency: 3 });
    this.buttons = [this.no, this.yes].map((button) => new Transition(button, { type: 'Boing', frequency: 3 }));
    this.focused = this.yes;
    this.resolve = null;
    this.closing = false;
    for (const button of [this.yes, this.no]) {
      pressable(button, () => this.#answer(button === this.yes), () => this.#ready());
      button.addEventListener('pointermove', () => {
        if (this.input.device === 'pointer' && this.#ready()) this.#focus(button, true);
      });
    }
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** Asks; resolves to true (Yes) or false (No, or Back). */
  ask({ title, text }) {
    this.heading.textContent = title;
    this.body.textContent = text;
    this.element.hidden = false;
    this.closing = false;
    this.#focus(this.yes, false);
    this.panel.set(false);
    this.panel.in();
    for (const t of this.buttons) t.set(false);
    wait(BUTTON_DELAY).then(() => {
      if (!this.isOpen || this.closing) return;
      for (const t of this.buttons) t.in();
    });
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  command(command) {
    if (command === 'back') {
      if (this.#ready()) this.#answer(false, 'back');
    } else if (command === 'confirm') {
      if (this.#ready()) tap(this.focused, () => this.#answer(this.focused === this.yes));
    } else if (command === 'left') {
      this.#focus(this.no, true);
    } else if (command === 'right') {
      this.#focus(this.yes, true);
    }
  }

  /** Put away without an answer (No), e.g. when the room's race starts. */
  dismiss() {
    if (!this.isOpen) return;
    this.element.hidden = true;
    this.closing = false;
    this.resolve?.(false);
    this.resolve = null;
  }

  #ready() {
    return this.isOpen && !this.closing && this.buttons.every((t) => t.state === 'shown');
  }

  #focus(button, sound) {
    if (sound && button !== this.focused) play('navigate');
    this.focused = button;
    this.yes.classList.toggle('is-selected', button === this.yes);
    this.no.classList.toggle('is-selected', button === this.no);
    if (this.input.device !== 'pointer') button.focus({ preventScroll: true });
  }

  async #answer(yes, sound = yes ? 'select' : 'back') {
    if (this.closing) return;
    this.closing = true;
    play(sound);
    this.element.classList.add('is-closing');
    await Promise.all([this.panel.out(), ...this.buttons.map((t) => t.out())]);
    this.element.hidden = true;
    this.element.classList.remove('is-closing');
    this.closing = false;
    const resolve = this.resolve;
    this.resolve = null;
    resolve?.(yes);
  }
}
