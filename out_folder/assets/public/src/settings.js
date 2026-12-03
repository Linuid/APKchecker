// The Settings screen, like the game's (its Screens/Settings): Back in the corner, More Games
// between two cars, and Audio, Controls, Graphics and Credits along the bottom (the game's Privacy
// is left out, the other four spread evenly). As in
// the game everything comes in on its own transition when the screen opens and goes out when
// Back (or B / Esc) closes it, Audio has the focus first, left and right move along the bottom
// row and up and down move between it and More Games. Audio, Controls, Graphics and Credits open
// their screens once everything has gone out; More Games doesn't exist in this remake yet, so it
// opens a "Coming Soon" message box.
import { pressable, tap } from './game-button.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const ROW = ['audio', 'controls', 'graphics', 'credits'];      // the game's Privacy is left out
// each part's transition in the game's Settings screen (offsets in layout units)
const TRANSITIONS = {
  audio: { type: 'OffsetBounce', frequency: 4, offset: [-200, 250] },
  controls: { type: 'OffsetBounce', frequency: 3, offset: [-100, 250] },
  graphics: { type: 'OffsetBounce', frequency: 4, offset: [0, 250] },
  credits: { type: 'OffsetBounce', frequency: 4, offset: [200, 250] },
  'more-games': { type: 'Boing', frequency: 3 },
};
const COMING_SOON = {
  'more-games': 'More games are on the way.',
};

export class SettingsScreen {
  constructor(element, input, messageBox) {
    this.element = element;
    this.input = input;
    this.messageBox = messageBox;
    this.onBack = null;
    this.onAudio = null;
    this.onGraphics = null;
    this.onControls = null;
    this.onCredits = null;
    this.back = element.querySelector('.back-button');
    this.row = ROW.map((action) => element.querySelector(`[data-action="${action}"]`));
    this.moreGames = element.querySelector('[data-action="more-games"]');
    this.buttons = [...this.row, this.moreGames];
    this.transitions = [
      ...this.buttons.map((b) => new Transition(b, TRANSITIONS[b.dataset.action])),
      new Transition(element.querySelector('.settings__car--bunny'), { type: 'Boing', frequency: 2.5 }),
      new Transition(element.querySelector('.settings__car--roller'), { type: 'Boing', frequency: 2.7 }),
    ];
    // Back is there as soon as the screen opens (the game's "Manual In") and slides off to the left
    this.backTransition = new Transition(this.back, { type: 'OffsetBounce', frequency: 3, damping: 0.6, offset: [-200, 0] });
    this.focused = null;
    this.lastInRow = this.row[0];
    this.active = false;
    this.busy = false;

    for (const button of this.buttons) {
      button.addEventListener('pointermove', () => {
        if (this.input.device === 'pointer') this.#move(button);
      });
      pressable(button, () => this.#press(button), () => this.#ready());
    }
    pressable(this.back, () => this.leave(), () => this.#ready());
  }

  enter() {
    this.element.hidden = false;
    this.#setActive(true);
    this.backTransition.set(true);
    for (const t of this.transitions) {
      t.set(false);
      t.in();
    }
    this.select(this.row[0]);
  }

  /** Back: everything goes out, then the screen before comes back. */
  async leave() {
    if (!this.#ready()) return;
    play('back');
    await this.#close();
    this.onBack?.();
  }

  /** Everything goes out, as the game's screens do before the next one shows. */
  async #close() {
    this.busy = true;
    this.#setActive(false);
    await Promise.all([this.backTransition.out(), ...this.transitions.map((t) => t.out())]);
    this.element.hidden = true;
    this.busy = false;
  }

  select(button) {
    this.focused = button;
    if (this.row.includes(button)) this.lastInRow = button;
    this.buttons.forEach((b) => b.classList.toggle('is-selected', b === button));
    if (this.input.device !== 'pointer') button.focus({ preventScroll: true });
  }

  command(command) {
    if (!this.active) return;
    const i = this.row.indexOf(this.focused);
    if (command === 'left' && i > 0) this.#move(this.row[i - 1]);
    else if (command === 'right' && i >= 0 && i < this.row.length - 1) this.#move(this.row[i + 1]);
    else if (command === 'up' && i >= 0) this.#move(this.moreGames);
    else if (command === 'down' && this.focused === this.moreGames) this.#move(this.lastInRow);
    else if (command === 'confirm' && this.#ready()) tap(this.focused, () => this.#press(this.focused));
    else if (command === 'back') this.leave();
  }

  /** The player moving the selection: the game's UI/Navigate sound when it lands somewhere new. */
  #move(button) {
    if (button === this.focused) return;
    this.select(button);
    play('navigate');
  }

  /** Buttons take presses once they have finished coming in, as in the game. */
  #ready() {
    return this.active && !this.busy && !this.messageBox.isOpen && this.transitions.every((t) => t.state === 'shown');
  }

  #press(button) {
    if (!this.#ready()) return;
    play('select');
    const opens = { audio: 'onAudio', controls: 'onControls', graphics: 'onGraphics', credits: 'onCredits' }[button.dataset.action];
    if (opens) this.#close().then(() => this[opens]?.());
    else this.messageBox.open({ title: 'Coming Soon', text: COMING_SOON[button.dataset.action] }, () => this.select(button));
  }

  #setActive(active) {
    this.active = active;
    this.element.classList.toggle('is-inactive', !active);
  }
}
