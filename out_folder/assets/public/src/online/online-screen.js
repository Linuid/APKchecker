// The Online Multiplayer screen, opened from the main menu (or straight away by a join link,
// ?room=CODE): the player's name at the top, the public races on the server (room-list.js, live
// while the screen is up), and on the right Quick Join, Create Room and Join with Code. It is laid
// out and animated like the game's own menus, over the Quick Race screens' sky (the camera cuts
// there): the name and the code in the game's text fields (text-field.js), the list in the car
// select's panel, the Large buttons springing up from the right, and the footer's hint.
// - The name is needed (1 to 16 characters): it is what the other racers see, and what the
//   results show for the winner. It is kept in this browser for next time.
// - A race in the list: A (or a click) joins it. Quick Join joins the fullest open race, or makes
//   one. Create Room asks for the room's name and whether it is public (room-box.js). Join with
//   Code takes the 4-letter code of a friend's room, public or private (a join link fills it in).
// - Keyboard: type into a field when it has the focus; Enter moves on (in the code field it
//   joins). Gamepad: A on a field opens the on-screen keyboard (keyboard.js).
// - While the server is being reached the footer says so, and Back gives up and goes back.
// What happens next is the online controller's (online.js): onCreate(name, room),
// onQuickJoin(name), onJoin(name, code).
import { shrinkToFit } from '../card-list.js';
import { tap } from '../game-button.js';
import { MenuScreen } from '../menu-screen.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';
import { RoomList } from './room-list.js';
import { TextField, cleanCode, cleanName } from './text-field.js';

const SAVED_NAME = 'bbr.online.name';
const HINT = 'Pick a race to join, or make your own. A friend\'s private race joins with its code.';

export class OnlineScreen extends MenuScreen {
  /** keyboard: the on-screen keyboard; roomBox: the RoomBox; garage, tracks, cups: for the list. */
  constructor(element, input, background, messageBox, { keyboard, roomBox, garage, tracks, cups = [] }) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    this.keyboard = keyboard;
    this.roomBox = roomBox;
    this.onCreate = null;
    this.onQuickJoin = null;
    this.onJoin = null;
    this.pending = false;
    const $ = (selector) => element.querySelector(selector);
    this.hint = $('.footer-text');
    this.hint.textContent = HINT;
    this.name = new TextField($('[data-part="name"]'), {
      max: 16,
      filter: cleanName,
      onChange: (text) => saveName(text),
      onEnter: () => this.#move(this.#afterName()),
    });
    this.code = new TextField($('[data-part="code"]'), {
      max: 4,
      filter: cleanCode,
      onEnter: () => {
        if (this.code.value.length === 4) this.#pressJoin();
        else this.#move('join');
      },
    });
    this.name.value = loadName();
    this.list = new RoomList($('.room-list'), {
      garage,
      tracks,
      cups,
      onJoin: (room) => this.#joinRoom(room),
      onPoint: () => {
        if (this.focused !== 'list') this.select('list');
      },
      canUse: () => this.ready(),
    });
    // the name pops in (Boing), the list's panel too, the buttons spring in from the right like
    // the settings' bottom row, the footer up from below
    for (const part of element.querySelectorAll('.online__label, .text-field, .room-list')) {
      this.transitions.push(new Transition(part, { type: 'Boing', frequency: 3 }));
    }
    const buttons = ['quick', 'create', 'join'].map((action) => $(`[data-action="${action}"]`));
    buttons.forEach((button, i) => this.transitions.push(new Transition(button, { type: 'OffsetBounce', frequency: 3 + i * 0.5, offset: [300, 0] })));
    this.transitions.push(new Transition($('.footer'), { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }));
    const toList = () => (this.list.count ? 'list' : null);
    this.add('name', this.name.element, { nav: { down: () => toList() ?? 'quick', right: 'quick' }, press: () => this.#edit(this.name) });
    this.add('list', this.list.element, { nav: { up: 'name', right: 'quick' }, enabled: () => this.list.count > 0 });
    this.add('quick', buttons[0], { nav: { up: 'name', down: 'create', left: toList }, press: () => this.#quickJoin() });
    this.add('create', buttons[1], { nav: { up: 'quick', down: 'code', left: toList }, press: () => this.#create() });
    this.add('code', this.code.element, { nav: { up: 'create', down: 'join', left: toList }, press: () => this.#edit(this.code) });
    this.add('join', buttons[2], { nav: { up: 'code', left: toList }, press: () => this.#joinCode() });
  }

  /** Opens with the name focused if there is none yet (ready to type), else on Join with Code when
   * a code came with a link, else on the list (or Quick Join while it is empty). */
  enter(code = null) {
    this.name.value = loadName();                          // (as last typed here or on the LAN screen)
    if (code) this.code.value = code;
    this.first = !this.name.value.trim() ? 'name' : code && this.code.value.length === 4 ? 'join' : this.list.count ? 'list' : 'quick';
    this.pending = false;
    this.element.classList.remove('is-pending');
    this.hint.textContent = HINT;
    super.enter();
    this.background.moveCamera('quickRace', 0);          // the Quick Race screens' sky
    shrinkToFit(this.hint, 1000);                          // (measured now it shows)
    this.list.fit();
    if (this.first === 'name') this.name.focus();          // typing straight away
  }

  async close() {
    this.name.blur();
    this.code.blur();
    if (this.keyboard.isOpen) this.keyboard.close('back');
    this.roomBox.dismiss();
    await super.close();
  }

  /** Straight away, without the way out (a race starting, the connection lost). */
  hide() {
    this.name.blur();
    this.code.blur();
    this.roomBox.dismiss();
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen && !this.keyboard.isOpen && !this.roomBox.isOpen && !this.pending;
  }

  select(name) {
    super.select(name);
    this.list.focus(name === 'list');
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (this.keyboard.isOpen) {
      this.keyboard.command(command);
      return;
    }
    if (this.roomBox.isOpen) {
      this.roomBox.command(command);
      return;
    }
    if (this.pending && command !== 'back') return;         // reaching the server: only Back
    if (this.focused === 'list') {
      // the list's own rows: up and down through them, A joins (leaving it past its ends)
      if ((command === 'up' || command === 'down') && this.ready() && this.list.move(command === 'up' ? -1 : 1)) return;
      if (command === 'down') return;
      if (command === 'confirm') {
        const row = this.list.rows[this.list.index];
        if (this.ready() && row) tap(row.element, () => this.list.press());
        return;
      }
    }
    super.command(command);
  }

  /** Back works while the server is being reached too: it gives up. */
  async leave(sound = 'back') {
    if (!this.active || this.busy) return;
    this.pending = false;
    await super.leave(sound);
  }

  /** The public races, as the server lists them (or null and why there are none to show). */
  setRooms(rooms, why = null) {
    if (rooms) this.list.set(rooms);
    else this.list.state(why);
    if (this.focused === 'list' && !this.list.count && this.active) this.select('quick');
  }

  /** The server is being reached (the footer says so: `text`), or not any more (null). */
  setPending(text) {
    this.pending = Boolean(text);
    if (this.pending) {
      this.name.blur();              // (so a message box after it gets the keys)
      this.code.blur();
    }
    this.element.classList.toggle('is-pending', this.pending);
    this.#hint(text ?? HINT);
  }

  /** Back on this screen after something went wrong: the focus where it was (or somewhere it
   * can be). */
  refocus(name = this.focused) {
    this.select(this.items.get(name)?.enabled() ? name : 'quick');
  }

  #hint(text) {
    this.hint.textContent = text;
    shrinkToFit(this.hint, 1000);
  }

  /** Enter in a field: the focus moves on, and the typing stops (the keys typed never reached the
   * menus' input, so it may still think the mouse is in use and not move the page's focus). */
  #move(name) {
    this.name.blur();
    this.code.blur();
    if (name === this.focused) return;
    play('navigate');
    this.select(name);
  }

  /** A field pressed: the keyboard types into it, or the on-screen keyboard comes up for a gamepad. */
  #edit(field) {
    if (this.input.device !== 'gamepad') {
      field.focus();
      return;
    }
    play('select');
    field.blur();
    const code = field === this.code;
    this.keyboard.open(field, {
      mode: code ? 'code' : 'name',
      title: code ? 'Room Code' : 'Your Name',
      onClose: () => {
        if (code) this.select(this.code.value.length === 4 ? 'join' : 'code');
        else this.select(this.name.value.trim() ? this.#afterName() : 'name');
      },
    });
  }

  /** Where the focus goes once the name is typed: Join with Code when a code is in (a join link),
   * else the list of races, or Quick Join while there are none. */
  #afterName() {
    return this.code.value.length === 4 ? 'join' : this.list.count ? 'list' : 'quick';
  }

  /** Enter in a full code field presses Join with Code, as if it had the focus. */
  #pressJoin() {
    this.code.blur();
    this.select('join');
    tap(this.items.get('join').element, () => {
      if (this.ready()) this.#joinCode();
    });
  }

  #quickJoin() {
    const name = this.#checkName();
    if (!name) return;
    play('select');
    this.onQuickJoin?.(name);
  }

  /** Create Room: the room's name (the player's name's "... 's Race") and Public, then the room. */
  async #create() {
    const name = this.#checkName();
    if (!name) return;
    play('select');
    const standard = `${name}'s Race`.slice(0, 24);
    const room = await this.roomBox.ask({ title: 'Create Room', action: 'Create', name: standard, public: true, fallback: standard });
    if (!this.active) return;
    if (!room) {
      this.select('create');
      return;
    }
    this.onCreate?.(name, room);
  }

  #joinRoom(room) {
    const name = this.#checkName();
    if (!name) return;
    play('select');
    this.onJoin?.(name, room.code);
  }

  #joinCode() {
    const name = this.#checkName();
    if (!name) return;
    if (this.code.value.length !== 4) {
      this.#problem({ title: 'Room Code', text: 'Type the 4-letter code of the race you want to join.' }, 'code');
      return;
    }
    play('select');
    this.onJoin?.(name, this.code.value);
  }

  /** The name, trimmed, or null (and a message) when there is none. */
  #checkName() {
    const name = this.name.value.trim();
    if (name) return name;
    this.#problem({ title: 'Your Name', text: 'Type your name first. The other racers see it, and the winner\'s name shows at the end.' }, 'name');
    return null;
  }

  /** Something missing: UI/Alert and a message box, then the focus on what needs filling in. */
  #problem(message, part) {
    play('alert');
    this.name.blur();
    this.code.blur();
    this.messageBox.open(message, () => {
      this.select(part);
      if (this.input.device !== 'gamepad') (part === 'name' ? this.name : this.code).focus();
    });
  }
}

/** The player's name as last typed (the LAN screen shares it). */
export function loadName() {
  try {
    return cleanName(localStorage.getItem(SAVED_NAME) ?? '');
  } catch {
    return '';
  }
}

export function saveName(name) {
  try {
    localStorage.setItem(SAVED_NAME, name);
  } catch { /* storage is off: it lasts until the page closes */ }
}
