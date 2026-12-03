// A room's name and whether it is public, asked in the game's message box (the Online
// Multiplayer screen's Create Room, the lobby's Room Settings): its panel and heading, the room's
// name in a text field (text-field.js), the game's check box for Public ("anyone online can join";
// off, only the code does), and the question box's two buttons, Cancel and Create (or Save).
// Like the message box it pops open on the Boing spring over the blurred screen, the buttons 0.2 s
// later. Up and down move between the name, Public and the buttons, left and right between the
// buttons; A presses (on the name: the keyboard types into it, or the on-screen keyboard comes up
// for a gamepad); B is Cancel. The screen that asked sends it its commands while it is open.
import { CheckBox } from '../controls.js';
import { pressable, tap } from '../game-button.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';
import { TextField, cleanRoomName } from './text-field.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BUTTON_DELAY = 200;     // ms: the game's Delay01 before the buttons appear
const ORDER = ['name', 'public', 'buttons'];

export class RoomBox {
  /** keyboard: the on-screen keyboard (a gamepad types the name with it). */
  constructor(element, input, keyboard) {
    this.element = element;
    this.input = input;
    this.keyboard = keyboard;
    const $ = (selector) => element.querySelector(selector);
    this.heading = $('.message-box__heading');
    this.no = $('[data-answer="no"]');
    this.yes = $('[data-answer="yes"]');
    this.note = $('.checkbox__note');
    this.isPublic = true;
    this.fallback = '';                 // the name when the field is left empty
    this.field = new TextField($('[data-part="room-name"]'), {
      max: 24,
      filter: cleanRoomName,
      onEnter: () => this.#focus('yes', true),
    });
    this.check = new CheckBox($('[data-part="public"]'), {
      get: () => this.isPublic,
      set: (on) => {
        this.isPublic = on;
        this.#note();
      },
      canUse: () => this.#ready(),
    });
    this.parts = { name: this.field.element, public: this.check.element, no: this.no, yes: this.yes };
    this.panel = new Transition($('.message-box__window'), { type: 'Boing', frequency: 3 });
    this.buttons = [this.no, this.yes].map((button) => new Transition(button, { type: 'Boing', frequency: 3 }));
    this.focused = 'name';
    this.resolve = null;
    this.closing = false;
    for (const [name, part] of Object.entries(this.parts)) {
      part.addEventListener('pointermove', () => {
        if (this.input.device === 'pointer' && this.#ready()) this.#focus(name, true);
      });
    }
    pressable(this.no, () => this.#answer(false), () => this.#ready());
    pressable(this.yes, () => this.#answer(true), () => this.#ready());
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** Asks; resolves to { name, public }, or null (Cancel). title: the heading; action: the right
   * button's name; name, public: what the room has now; fallback: the name for an empty field. */
  ask({ title, action, name, public: isPublic = true, fallback = name }) {
    this.heading.textContent = title;
    this.yes.textContent = action;
    this.field.value = name;
    this.field.input.placeholder = fallback;
    this.fallback = fallback;
    this.isPublic = isPublic;
    this.check.sync();
    this.#note();
    this.element.hidden = false;
    this.closing = false;
    this.panel.set(false);
    this.panel.in();
    for (const t of this.buttons) t.set(false);
    wait(BUTTON_DELAY).then(() => {
      if (!this.isOpen || this.closing) return;
      for (const t of this.buttons) t.in();
    });
    this.#focus('name', false);
    if (this.input.device !== 'gamepad') this.field.focus();      // typing straight away
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  command(command) {
    if (this.keyboard.isOpen) {
      this.keyboard.command(command);
      return;
    }
    if (!this.#ready()) return;
    const row = this.focused === 'no' || this.focused === 'yes' ? 'buttons' : this.focused;
    if (command === 'back') {
      this.#answer(false);
    } else if (command === 'confirm') {
      if (this.focused === 'name') this.#edit();
      else if (this.focused === 'public') this.check.confirm();
      else tap(this.parts[this.focused], () => this.#answer(this.focused === 'yes'));
    } else if (command === 'up' || command === 'down') {
      const next = ORDER[ORDER.indexOf(row) + (command === 'up' ? -1 : 1)];
      if (next) this.#focus(next === 'buttons' ? 'yes' : next, true);
    } else if (row === 'buttons') {
      this.#focus(command === 'left' ? 'no' : 'yes', true);
    }
  }

  /** Put away without an answer (Cancel), e.g. when the room's race starts. */
  dismiss() {
    if (!this.isOpen) return;
    this.field.blur();
    if (this.keyboard.isOpen && this.keyboard.field === this.field) this.keyboard.close('back');
    this.element.hidden = true;
    this.closing = false;
    this.resolve?.(null);
    this.resolve = null;
  }

  #ready() {
    return this.isOpen && !this.closing && this.buttons.every((t) => t.state === 'shown') && !this.keyboard.isOpen;
  }

  #note() {
    this.note.textContent = this.isPublic ? 'Anyone online can join' : 'Only with the code or link';
  }

  #focus(name, sound) {
    if (sound && name !== this.focused) play('navigate');
    this.focused = name;
    for (const [part, element] of Object.entries(this.parts)) element.classList.toggle('is-selected', part === name);
    if (name !== 'name') this.field.blur();
    if (this.input.device !== 'pointer') this.parts[name].focus({ preventScroll: true });
  }

  /** The name pressed: the keyboard types into it, or the on-screen keyboard comes up for a gamepad. */
  #edit() {
    if (this.input.device !== 'gamepad') {
      this.field.focus();
      return;
    }
    play('select');
    this.field.blur();
    this.keyboard.open(this.field, { mode: 'name', title: 'Room Name', onClose: () => this.#focus('yes', false) });
  }

  async #answer(yes) {
    if (this.closing) return;
    this.closing = true;
    this.field.blur();
    play(yes ? 'select' : 'back');
    this.element.classList.add('is-closing');
    await Promise.all([this.panel.out(), ...this.buttons.map((t) => t.out())]);
    this.element.hidden = true;
    this.element.classList.remove('is-closing');
    this.closing = false;
    const resolve = this.resolve;
    this.resolve = null;
    resolve?.(yes ? { name: this.field.value.trim() || this.fallback, public: this.isPublic } : null);
  }
}
