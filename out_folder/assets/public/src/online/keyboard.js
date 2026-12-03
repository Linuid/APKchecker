// The on-screen keyboard: how a gamepad types a name or a room code (a gamepad can't type into a
// text box). It comes up over the screen like the game's message boxes (its panel, the game's
// post-race panel, pops open on the Boing spring), with the field's name on the panel's tab, the
// text typed so far, and a grid of keys in the game's square buttons.
// - The d-pad or stick moves between the keys (going round at the ends), A presses one, B takes
//   the last character away (or, with nothing typed, closes the keyboard). Done closes it.
// - Letters start with a capital (at the start and after a space), then go small; Shift swaps.
// - For a room code only the capitals a code can have are there (no I or O) and the keyboard
//   closes by itself once the code's four letters are in.
// A mouse or finger can press the keys too, and keys typed on a keyboard go straight in.
import { pressable, tap } from '../game-button.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';

// the grid: 10 columns; each key [label, columns wide]
const ROWS = [
  ['1234567890'],
  ['QWERTYUIOP'],
  ['ASDFGHJKL-'],
  ["ZXCVBNM._'"],
  [['Shift', 2], ['Space', 4], ['Delete', 2], ['Done', 2]],
];
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';     // the letters a room code can have

export class ScreenKeyboard {
  constructor(element) {
    this.element = element;
    this.field = null;
    this.mode = 'name';
    this.caps = true;
    this.onClose = null;
    this.keys = [];                                     // { label, row, col, width, element }
    element.innerHTML = '<div class="osk__blur"></div><div class="osk__window">'
      + '<span class="osk__back osk__back--left"></span><span class="osk__back osk__back--middle"></span><span class="osk__back osk__back--right"></span>'
      + '<p class="osk__title large-font"></p><p class="osk__text button-font"><span class="osk__value"></span><span class="osk__caret"></span></p>'
      + '<div class="osk__keys"></div></div>';
    this.window = element.querySelector('.osk__window');
    this.title = element.querySelector('.osk__title');
    this.text = element.querySelector('.osk__value');
    const grid = element.querySelector('.osk__keys');
    ROWS.forEach((row, r) => {
      let col = 0;
      const keys = typeof row[0] === 'string' ? [...row[0]].map((label) => [label, 1]) : row;
      for (const [label, width] of keys) {
        const button = document.createElement('button');
        button.className = `osk__key${width > 1 ? ' osk__key--wide' : ''} ${width > 1 ? 'medium-font' : 'button-font'}`;
        button.style.cssText = `--c: ${col}; --r: ${r}; --w: ${width}`;
        button.textContent = label;
        button.tabIndex = -1;
        grid.append(button);
        const key = { label, row: r, col, width, element: button };
        this.keys.push(key);
        button.addEventListener('pointermove', () => {
          if (this.isOpen && key !== this.focused && this.#enabled(key)) this.#focus(key, true);
        });
        pressable(button, () => this.#press(key), () => this.#ready() && this.#enabled(key));
        col += width;
      }
    });
    this.panel = new Transition(this.window, { type: 'Boing', frequency: 3 });
    this.focused = this.keys[0];
    this.column = 0;
    // keys typed on a keyboard while it is up go straight in (before the menus' input sees them)
    this.onKey = (e) => {
      if (!this.isOpen || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ' && this.mode === 'code') return;
      e.preventDefault();
      e.stopPropagation();
      this.#type(this.mode === 'code' ? e.key.toUpperCase() : e.key);
    };
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** Types into `field` (a TextField): mode 'name' or 'code'; title: the panel's heading;
   * onClose(): once it has gone (the screen moves its focus on). */
  open(field, { mode = 'name', title = '', onClose = null } = {}) {
    this.field = field;
    this.mode = mode;
    this.onClose = onClose;
    this.title.textContent = title;
    this.caps = mode === 'code' || !field.value || field.value.endsWith(' ');
    this.element.hidden = false;
    this.element.classList.toggle('osk--code', mode === 'code');
    this.#labels();
    this.#show();
    this.panel.set(false);
    this.panel.in();
    const first = this.keys.find((k) => k.label === (mode === 'code' ? 'Q' : 'Done'));
    this.column = first.col;
    this.#focus(first, false);
    addEventListener('keydown', this.onKey, { capture: true });
  }

  async close(sound = 'select') {
    if (!this.isOpen || this.closing) return;
    this.closing = true;
    removeEventListener('keydown', this.onKey, { capture: true });
    play(sound);
    this.element.classList.add('is-closing');
    await this.panel.out();
    this.element.hidden = true;
    this.element.classList.remove('is-closing');
    this.closing = false;
    this.onClose?.();
  }

  /** Menu commands while it is up: move, press, or B to take a character away. */
  command(command) {
    if (!this.#ready()) return;
    if (command === 'confirm') tap(this.focused.element, () => this.#press(this.focused));
    else if (command === 'back') {
      if (this.field.value) {
        play('back');
        this.field.erase();
        this.#after();
      } else {
        this.close('back');
      }
    } else if (command === 'left' || command === 'right') this.#across(command === 'left' ? -1 : 1);
    else if (command === 'up' || command === 'down') this.#along(command === 'up' ? -1 : 1);
  }

  #ready() {
    return this.isOpen && !this.closing;
  }

  #press(key) {
    if (!this.#ready() || !this.#enabled(key)) return;
    if (key.label === 'Done') {
      this.close('select');
      return;
    }
    play('select');
    if (key.label === 'Shift') {
      this.caps = !this.caps;
      this.#labels();
    } else if (key.label === 'Delete') {
      this.field.erase();
      this.#after();
    } else {
      this.#type(key.label === 'Space' ? ' ' : this.#case(key.label));
    }
  }

  #type(character) {
    if (this.mode === 'code' && !CODE_LETTERS.includes(character)) return;
    if (this.field.value.length >= this.field.max) return;
    this.field.type(character);
    this.#after();
    if (this.mode === 'code' && this.field.value.length >= this.field.max) this.close('select');
  }

  /** After a change: capitals again after a space (or with nothing typed), the text shown. */
  #after() {
    const value = this.field.value;
    if (this.mode === 'name') {
      this.caps = !value || value.endsWith(' ');
      this.#labels();
    }
    this.#show();
  }

  #show() {
    this.text.textContent = this.field.value;
  }

  #case(label) {
    return /[A-Z]/.test(label) && !this.caps ? label.toLowerCase() : label;
  }

  #labels() {
    for (const key of this.keys) {
      if (key.width === 1) key.element.textContent = this.#case(key.label);
      key.element.classList.toggle('is-disabled', !this.#enabled(key));
    }
    this.keys.find((k) => k.label === 'Shift').element.classList.toggle('is-on', this.caps && this.mode === 'name');
  }

  /** A room code has capitals only, and no I or O. */
  #enabled(key) {
    if (this.mode !== 'code') return true;
    return key.label === 'Delete' || key.label === 'Done' || CODE_LETTERS.includes(key.label);
  }

  /** Left and right: the next key along the row that can be pressed, going round. */
  #across(step) {
    const row = this.keys.filter((k) => k.row === this.focused.row);
    let i = row.indexOf(this.focused);
    for (let n = 0; n < row.length; n++) {
      i = (i + step + row.length) % row.length;
      if (this.#enabled(row[i])) {
        this.column = row[i].col;
        this.#focus(row[i], true);
        return;
      }
    }
  }

  /** Up and down: the key under the same column in the next row that has one to press. */
  #along(step) {
    const rows = ROWS.length;
    let r = this.focused.row;
    for (let n = 0; n < rows; n++) {
      r = (r + step + rows) % rows;
      const candidates = this.keys.filter((k) => k.row === r && this.#enabled(k));
      if (!candidates.length) continue;
      const under = candidates.find((k) => this.column >= k.col && this.column < k.col + k.width);
      const nearest = under ?? candidates.reduce((a, b) => (Math.abs(b.col - this.column) < Math.abs(a.col - this.column) ? b : a));
      this.#focus(nearest, true);
      return;
    }
  }

  #focus(key, sound) {
    if (sound && key !== this.focused) play('navigate');
    this.focused = key;
    for (const k of this.keys) k.element.classList.toggle('is-selected', k === key);
  }
}
