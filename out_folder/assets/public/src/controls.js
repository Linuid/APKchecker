// The game's settings controls, working as its code runs them:
// - Slider (VuSliderEntity): ten bars in a frame. Left and right take one away or add one; a
//   press or drag on a bar lights the bars up to it, and just left of the first turns them all
//   off. Every change plays UI/Navigate. Some settings apply a moment later (its Refresh Time).
// - CheckBox (VuCheckBoxBaseEntity): toggles on a press or on confirm; checking plays UI/Select,
//   unchecking UI/Back.
// - SwitchBox (the UI/Button_Switch template): a choice between two arrows; left and right (or
//   the arrows) step through the choices and stop at the ends, with UI/Navigate each time.
// A screen gives each control its setting (get and set) and moves the focus between them.
import { pressable } from './game-button.js';
import { play } from './sound.js';

const BARS = 10;
// the Audio screen's bars: 35 x 60 at (50, 15) inside the frame, 41 apart (layout units)
const BAR = { x: 50, y: 15, width: 35, height: 60, step: 41 };

export class Slider {
  /** element: a .slider (frame, name, bars); get and set: the setting as 0 to 1; bar and width:
   * the bars' rectangle and the frame's width (layout units); refresh: seconds before a change
   * is applied; canUse: whether the screen takes input now. */
  constructor(element, { get, set, bar = BAR, width = 500, refresh = 0, canUse = () => true }) {
    Object.assign(this, { element, get, set, bar, width, refresh, canUse });
    this.enabled = true;
    this.shown = 0;              // bars lit; the setting follows after `refresh` seconds
    this.timer = null;
    const bars = element.querySelector('.slider__bars');
    for (let i = 0; i < BARS; i++) {
      const b = document.createElement('i');
      b.className = 'slider__bar';
      b.style.setProperty('--i', i);
      bars.append(b);
    }
    element.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.enabled || !this.canUse()) return;
      element.setPointerCapture(e.pointerId);
      this.#touch(e);
    });
    element.addEventListener('pointermove', (e) => {
      if (element.hasPointerCapture(e.pointerId)) this.#touch(e);
    });
  }

  /** Show the setting as it is now (lit bars: the value rounded to the nearest bar). */
  sync() {
    this.shown = Math.trunc(this.get() * BARS + 0.5);
    this.#draw();
  }

  left() {
    this.#setBars(this.shown - 1);
  }

  right() {
    this.#setBars(this.shown + 1);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.element.classList.toggle('is-disabled', !enabled);
  }

  #setBars(count) {
    if (count < 0 || count > BARS || count === this.shown) return;
    this.shown = count;
    this.#draw();
    if (!this.refresh) this.set(count / BARS);
    else this.timer ??= setTimeout(() => {                 // the game's timer runs from the first change
      this.timer = null;
      this.set(this.shown / BARS);
    }, this.refresh * 1000);
    play('navigate');
  }

  /** A press or drag at the pointer: which bar it is on, if any (the game's touch rectangles). */
  #touch(e) {
    const box = this.element.getBoundingClientRect();
    const g = box.width / this.width;
    const x = (e.clientX - box.left) / g;
    const y = (e.clientY - box.top) / g;
    const { bar } = this;
    if (y < bar.y || y > bar.y + bar.height) return;
    for (let i = -1; i < BARS; i++) {                      // -1: the space left of the first bar
      const left = bar.x + bar.step * i;
      if (x >= left && x <= left + bar.width) {
        this.#setBars(i + 1);
        return;
      }
    }
  }

  #draw() {
    this.element.querySelectorAll('.slider__bar').forEach((b, i) => b.classList.toggle('is-on', i < this.shown));
    this.element.setAttribute('aria-valuenow', String(this.shown));
  }
}

export class CheckBox {
  constructor(element, { get, set, canUse = () => true }) {
    Object.assign(this, { element, get, set, canUse });
    // the game toggles as soon as the box is touched, not on letting go
    element.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && this.canUse()) this.toggle();
    });
  }

  confirm() {
    this.toggle();
  }

  toggle() {
    const on = !this.get();
    play(on ? 'select' : 'back');
    this.set(on);
    this.sync();
  }

  sync() {
    const on = Boolean(this.get());
    this.element.classList.toggle('is-checked', on);
    this.element.setAttribute('aria-checked', String(on));
  }
}

export class SwitchBox {
  /** labels: the name of each value; rightStep: what right adds (the game's Shader Complexity
   * counts down to the right, from Low (2) to High (0)). */
  constructor(element, { get, set, min, max, labels, rightStep = 1, canUse = () => true }) {
    Object.assign(this, { element, get, set, min, max, labels, rightStep, canUse });
    this.value = element.querySelector('.switch__value');
    pressable(element.querySelector('.switch__arrow--left'), () => this.left(), () => this.canUse());
    pressable(element.querySelector('.switch__arrow--right'), () => this.right(), () => this.canUse());
  }

  left() {
    this.#step(-this.rightStep);
  }

  right() {
    this.#step(this.rightStep);
  }

  #step(delta) {
    play('navigate');
    this.set(Math.min(Math.max(this.get() + delta, this.min), this.max));
    this.sync();
  }

  sync() {
    this.value.textContent = this.labels[this.get()];
  }
}
