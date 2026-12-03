// A message box like the game's own (its MessageBox_SimpleA): a heading, a message and OK over
// the blurred screen. As in the game, the panel pops open on its Boing transition (a spring at
// 3 turns a second), OK pops in 0.2 s later and takes the focus, and pressing OK pops both away.
// The box is gone once its transitions have finished (0.3 s).
import { pressable, tap } from './game-button.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BUTTON_DELAY = 200;     // ms: the game's Delay01 before OK appears

export class MessageBox {
  constructor(element) {
    this.element = element;
    this.heading = element.querySelector('.message-box__heading');
    this.body = element.querySelector('.message-box__body');
    this.button = element.querySelector('.message-box__button');
    this.panel = new Transition(element.querySelector('.message-box__window'), { type: 'Boing', frequency: 3 });
    this.ok = new Transition(this.button, { type: 'Boing', frequency: 3 });
    this.onClose = null;
    this.opened = 0;
    this.closing = false;
    pressable(this.button, () => this.close('select'), () => this.#ready());
  }

  /** OK takes presses once it has popped in, as in the game. */
  #ready() {
    return this.isOpen && !this.closing && this.ok.state === 'shown';
  }

  get isOpen() {
    return !this.element.hidden;
  }

  command(command) {
    if (command === 'confirm' && this.#ready()) tap(this.button, () => this.close('select'));
    else if (command === 'back') this.close('back');
  }

  async open({ title, text }, onClose) {
    const opened = ++this.opened;
    this.heading.textContent = title;
    this.body.textContent = text;
    this.onClose = onClose;
    this.element.hidden = false;
    this.#fitHeading();
    this.panel.in();
    await wait(BUTTON_DELAY);
    if (opened !== this.opened || this.closing) return;
    this.ok.in();
    this.button.focus({ preventScroll: true });
  }

  /** The heading shrinks to fit its 460 units, as the game's does (its "Shrink To Fit"). */
  #fitHeading() {
    const heading = this.heading;
    heading.style.fontSize = '';
    const fit = heading.clientWidth / heading.scrollWidth;
    if (fit < 1) heading.style.fontSize = `calc(var(--g) * ${(55 * fit).toFixed(2)})`;
  }

  /** OK (UI/Select) or Back (UI/Back): only once the button is there, as in the game. */
  async close(sound = 'select') {
    if (!this.isOpen || this.closing || this.ok.state === 'hidden') return;
    this.closing = true;
    play(sound);
    this.element.classList.add('is-closing');                 // the blur fades away
    await Promise.all([this.panel.out(), this.ok.out()]);
    this.element.hidden = true;
    this.element.classList.remove('is-closing');
    this.closing = false;
    this.onClose?.();
  }
}
