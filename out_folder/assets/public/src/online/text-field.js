// A text field in the game's style, for the online screens (the player's name, a room code): the
// game's Large frame (the one its sliders and switches sit in), highlighted and pulsing like any
// focused part, with the text in the game's lettering. It is a real text box, so the keyboard
// types into it while it has the focus (a click or tap on it gives it the focus); a gamepad, which
// can't type, opens the on-screen keyboard instead (keyboard.js).
// While it takes typing, the keys it uses (letters, Space, Backspace, left and right) stay with it
// and don't reach the menus' input (input.js turns A, D, W, S, Space and Backspace into menu
// commands). Up and down still move the focus on, and Esc is still the game's Back. Enter (or
// Tab) is the field's own: onEnter.

export class TextField {
  /** element: a .text-field holding an <input>; max: the longest text; filter(text): the text as
   * it may be (e.g. capitals only); onChange(text) after each change; onEnter() for Enter / Tab. */
  constructor(element, { max, filter = (text) => text, onChange = null, onEnter = null }) {
    this.element = element;
    this.input = element.querySelector('input');
    this.max = max;
    this.filter = filter;
    this.onChange = onChange;
    this.onEnter = onEnter;
    this.input.maxLength = max;
    // the frame taking the menu's focus hands it to the text box, so typing goes in
    element.addEventListener('focus', () => this.input.focus({ preventScroll: true }));
    this.input.addEventListener('keydown', (e) => this.#key(e));
    this.input.addEventListener('input', () => this.#changed());
    this.input.addEventListener('focus', () => element.classList.add('is-typing'));
    this.input.addEventListener('blur', () => element.classList.remove('is-typing'));
  }

  get value() {
    return this.input.value;
  }

  set value(text) {
    this.input.value = this.filter(String(text ?? '')).slice(0, this.max);
  }

  /** Takes typing now (the caret shows). */
  focus() {
    this.input.focus({ preventScroll: true });
    const end = this.input.value.length;
    this.input.setSelectionRange(end, end);
  }

  blur() {
    this.input.blur();
  }

  get typing() {
    return document.activeElement === this.input;
  }

  #key(e) {
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      this.onEnter?.();
    } else if (!['ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) {
      e.stopPropagation();                  // the field's own key: typing, not a menu command
    }
  }

  #changed() {
    const clean = this.filter(this.input.value).slice(0, this.max);
    if (clean !== this.input.value) {
      const at = Math.min(this.input.selectionStart ?? clean.length, clean.length);
      this.input.value = clean;
      this.input.setSelectionRange(at, at);
    }
    this.onChange?.(clean);
  }

  /** Typed from the on-screen keyboard: adds a character, or takes the last one away. */
  type(character) {
    this.value = this.value + character;
    this.onChange?.(this.value);
  }

  erase() {
    this.value = this.value.slice(0, -1);
    this.onChange?.(this.value);
  }
}

/** A player's name as the server takes it: no control characters, 16 at most. */
export function cleanName(text) {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 16);
}

/** A room's name as the server takes it: no control characters, 24 at most. */
export function cleanRoomName(text) {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 24);
}

/** A room code as typed: capitals only (the codes use A to Z without I and O), 4 at most. */
/** A LAN host's address as it is typed: digits, dots and a colon before a port, e.g.
 * 192.168.1.20 or 192.168.1.20:41731 (a phone keyboard's decimal comma is a dot). */
export function cleanAddress(text) {
  return text.replace(/,/g, '.').replace(/[^0-9.:]/g, '').slice(0, 21);
}

export function cleanCode(text) {
  return text.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}
