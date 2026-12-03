// Menu input: keyboard, mouse / touch and gamepads, turned into simple commands.
// Listen for 'command' events: detail is 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back' |
// 'pause' (a gamepad's Start or View button: the race's pause menu; everywhere else main.js
// takes it as 'confirm'). The last device used is written to <body data-input="pointer|keyboard|
// gamepad"> so the page can show the matching prompts. Gamepads use the browser's standard
// mapping: A = 0, B = 1, View = 8, Start = 9, d-pad = 12..15, left stick = axes 0 / 1.

const KEYS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  a: 'left', d: 'right', w: 'up', s: 'down',
  Enter: 'confirm', ' ': 'confirm', Escape: 'back', Backspace: 'back',
};
const STICK = 0.55;          // how far the stick must lean to count as a direction
const FIRST_REPEAT = 380;    // ms before a held direction repeats
const REPEAT_EVERY = 140;    // ms between repeats

export class MenuInput extends EventTarget {
  constructor() {
    super();
    this.device = 'pointer';
    this.pads = new Map();   // gamepad index -> { held, next }
    this.lastPad = null;
    document.body.dataset.input = this.device;

    addEventListener('keydown', (e) => this.#onKey(e));
    // Browsers also send pointer events when things move under a still mouse (the buttons
    // bob), so only a real move switches to the pointer.
    this.lastPointer = null;
    addEventListener('pointermove', (e) => {
      const at = `${e.screenX},${e.screenY}`;
      if (this.lastPointer !== null && at !== this.lastPointer) this.#use('pointer');
      this.lastPointer = at;
    }, { passive: true });
    addEventListener('pointerdown', () => this.#use('pointer'), { passive: true });
    addEventListener('gamepadconnected', (e) => this.#emit('padconnected', e.gamepad));
    addEventListener('gamepaddisconnected', (e) => {
      this.pads.delete(e.gamepad.index);
      this.#emit('paddisconnected', e.gamepad);
    });
  }

  /** Read the gamepads; call once per frame. */
  poll(now) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const seen = new Set();
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      // Some controllers show up twice (e.g. XInput and HID). A copy that reports exactly
      // the same state as a controller already read this frame is skipped, so one press
      // doesn't count twice. Two real controllers differ as soon as either is used.
      const signature = `${pad.id}|${pad.buttons.map((b) => (b.pressed ? 1 : 0)).join('')}|${pad.axes.map((a) => Math.round(a * 4)).join(',')}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      let state = this.pads.get(pad.index);
      if (!state) this.pads.set(pad.index, (state = { held: {}, next: {} }));
      const button = (i) => Boolean(pad.buttons[i]?.pressed);
      const x = pad.axes[0] ?? 0;
      const y = pad.axes[1] ?? 0;
      this.#repeat(state, 'left', button(14) || x < -STICK, now, pad);
      this.#repeat(state, 'right', button(15) || x > STICK, now, pad);
      this.#repeat(state, 'up', button(12) || y < -STICK, now, pad);
      this.#repeat(state, 'down', button(13) || y > STICK, now, pad);
      this.#once(state, 'confirm', button(0), pad);
      this.#once(state, 'back', button(1), pad);
      this.#once(state, 'pause', button(9) || button(8), pad);
    }
  }

  /** A short buzz on the controller that was used last (if it can). */
  rumble(strength = 0.5, ms = 70) {
    const pad = this.lastPad && navigator.getGamepads?.()[this.lastPad.index];
    pad?.vibrationActuator?.playEffect?.('dual-rumble', {
      duration: ms, strongMagnitude: strength, weakMagnitude: strength,
    }).catch(() => {});
  }

  #onKey(e) {
    const command = KEYS[e.key] ?? KEYS[e.key.toLowerCase()];
    if (!command || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.repeat && (command === 'confirm' || command === 'back')) return;
    e.preventDefault();
    this.#use('keyboard');
    this.#emit('command', command);
  }

  #repeat(state, command, down, now, pad) {
    if (!down) {
      state.next[command] = 0;
      return;
    }
    if (!state.next[command]) {
      state.next[command] = now + FIRST_REPEAT;
      this.#fromPad(command, pad);
    } else if (now >= state.next[command]) {
      state.next[command] = now + REPEAT_EVERY;
      this.#fromPad(command, pad);
    }
  }

  #once(state, command, down, pad) {
    if (down && !state.held[command]) this.#fromPad(command, pad);
    state.held[command] = down;
  }

  #fromPad(command, pad) {
    this.lastPad = pad;
    this.#use('gamepad');
    this.#emit('command', command, true);
  }

  #use(device) {
    if (this.device === device) return;
    this.device = device;
    document.body.dataset.input = device;
    this.#emit('device', device);
  }

  /** fromPad: the command came from a gamepad (its B is the brake in a race, not Back); commands
   * sent from outside (the Android app's Back button, the touch HUD's pause) have no such mark. */
  #emit(type, detail, fromPad = false) {
    const event = new CustomEvent(type, { detail });
    event.fromPad = fromPad;
    this.dispatchEvent(event);
  }
}
