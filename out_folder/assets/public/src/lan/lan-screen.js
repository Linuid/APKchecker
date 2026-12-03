// The LAN Multiplayer screen, opened from the main menu: the Online Multiplayer screen's layout for
// games on the same Wi-Fi. The player's name at the top (the same name as online), the games the
// device hears on the LAN (in the online room list's rows: the host's face, the game's name, the
// host and the track, how many are in and whether it can be joined), and on the right Host Game,
// and the Host Address field with Join with Address: for a network that doesn't pass the games'
// broadcasts on (some routers don't), a player types the address the host's lobby shows. (A Wi-Fi
// that keeps its devices apart, "AP isolation", lets no LAN game through: a phone's hotspot does.)
// - A game in the list: A (or a click) joins it. Host Game makes this device the host (the
//   game's room server runs here, lan/host.js) and opens its lobby.
// - Keyboard: type into a field when it has the focus; Enter moves on (in the address field it
//   joins). Gamepad: A on a field opens the on-screen keyboard.
// - While a game is being reached the footer says so, and Back gives up and goes back.
// What happens next is online/online.js's (its LAN mode): onHost(name), onJoin(name, game),
// onJoinAddress(name, { address, port }).
import { shrinkToFit } from '../card-list.js';
import { tap } from '../game-button.js';
import { MenuScreen } from '../menu-screen.js';
import { loadName, saveName } from '../online/online-screen.js';
import { RoomList } from '../online/room-list.js';
import { TextField, cleanAddress, cleanName } from '../online/text-field.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';
import { parseAddress } from './lan.js';

const SAVED_ADDRESS = 'bbr.lan.address';
const HINT = 'Games on your Wi-Fi show up here. Host one, or join with the host\'s address.';

export class LanScreen extends MenuScreen {
  /** keyboard: the on-screen keyboard; garage, tracks, cups: for the list. */
  constructor(element, input, background, messageBox, { keyboard, garage, tracks, cups = [] }) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    this.keyboard = keyboard;
    this.onHost = null;
    this.onJoin = null;
    this.onJoinAddress = null;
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
    this.address = new TextField($('[data-part="address"]'), {
      max: 21,
      filter: cleanAddress,
      onChange: (text) => save(SAVED_ADDRESS, text),
      onEnter: () => this.#pressJoin(),
    });
    this.list = new RoomList($('.room-list'), {
      garage,
      tracks,
      cups,
      onJoin: (game) => this.#joinGame(game),
      onPoint: () => {
        if (this.focused !== 'list') this.select('list');
      },
      canUse: () => this.ready(),
    });
    for (const part of element.querySelectorAll('.online__label, .text-field, .room-list')) {
      this.transitions.push(new Transition(part, { type: 'Boing', frequency: 3 }));
    }
    const buttons = ['host', 'join'].map((action) => $(`[data-action="${action}"]`));
    buttons.forEach((button, i) => this.transitions.push(new Transition(button, { type: 'OffsetBounce', frequency: 3 + i * 0.5, offset: [300, 0] })));
    this.transitions.push(new Transition($('.footer'), { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }));
    const toList = () => (this.list.count ? 'list' : null);
    this.add('name', this.name.element, { nav: { down: () => toList() ?? 'host', right: 'host' }, press: () => this.#edit(this.name) });
    this.add('list', this.list.element, { nav: { up: 'name', right: 'host' }, enabled: () => this.list.count > 0 });
    this.add('host', buttons[0], { nav: { up: 'name', down: 'address', left: toList }, press: () => this.#host() });
    this.add('address', this.address.element, { nav: { up: 'host', down: 'join', left: toList }, press: () => this.#edit(this.address) });
    this.add('join', buttons[1], { nav: { up: 'address', left: toList }, press: () => this.#joinAddress() });
  }

  /** Opens with the name focused if there is none yet, else on the list (or Host Game while it is
   * empty). The name is the one last typed here or online. */
  enter() {
    this.name.value = loadName();
    this.address.value = load(SAVED_ADDRESS);
    this.first = !this.name.value.trim() ? 'name' : this.list.count ? 'list' : 'host';
    this.pending = false;
    this.element.classList.remove('is-pending');
    this.hint.textContent = HINT;
    super.enter();
    this.background.moveCamera('quickRace', 0);
    shrinkToFit(this.hint, 1000);
    this.list.fit();
    if (this.first === 'name') this.name.focus();
  }

  async close() {
    this.name.blur();
    this.address.blur();
    if (this.keyboard.isOpen) this.keyboard.close('back');
    await super.close();
  }

  /** Straight away, without the way out (a race starting, the connection lost). */
  hide() {
    this.name.blur();
    this.address.blur();
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen && !this.keyboard.isOpen && !this.pending;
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
    if (this.pending && command !== 'back') return;
    if (this.focused === 'list') {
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

  async leave(sound = 'back') {
    if (!this.active || this.busy) return;
    this.pending = false;
    await super.leave(sound);
  }

  /** The games heard on the LAN (or null and why there are none to show). */
  setRooms(games, why = null) {
    if (games) this.list.set(games);
    else this.list.state(why);
    if (this.focused === 'list' && !this.list.count && this.active) this.select('host');
  }

  /** A game is being reached or started (the footer says so: `text`), or not any more (null). */
  setPending(text) {
    this.pending = Boolean(text);
    if (this.pending) {
      this.name.blur();
      this.address.blur();
    }
    this.element.classList.toggle('is-pending', this.pending);
    this.hint.textContent = text ?? HINT;
    shrinkToFit(this.hint, 1000);
  }

  refocus(name = this.focused) {
    this.select(this.items.get(name)?.enabled() ? name : 'host');
  }

  #move(name) {
    this.name.blur();
    this.address.blur();
    if (name === this.focused) return;
    play('navigate');
    this.select(name);
  }

  #edit(field) {
    if (this.input.device !== 'gamepad') {
      field.focus();
      return;
    }
    play('select');
    field.blur();
    const address = field === this.address;
    this.keyboard.open(field, {
      mode: 'name',
      title: address ? 'Host Address' : 'Your Name',
      onClose: () => {
        if (address) this.select(parseAddress(this.address.value) ? 'join' : 'address');
        else this.select(this.name.value.trim() ? this.#afterName() : 'name');
      },
    });
  }

  #afterName() {
    return this.list.count ? 'list' : 'host';
  }

  #pressJoin() {
    this.address.blur();
    this.select('join');
    tap(this.items.get('join').element, () => {
      if (this.ready()) this.#joinAddress();
    });
  }

  #host() {
    const name = this.#checkName();
    if (!name) return;
    play('select');
    this.onHost?.(name);
  }

  #joinGame(game) {
    const name = this.#checkName();
    if (!name) return;
    play('select');
    this.onJoin?.(name, game);
  }

  #joinAddress() {
    const name = this.#checkName();
    if (!name) return;
    const target = parseAddress(this.address.value);
    if (!target) {
      this.#problem({ title: 'Host Address', text: 'Type the address the host\'s lobby shows, like 192.168.1.20.' }, 'address');
      return;
    }
    play('select');
    this.onJoinAddress?.(name, target);
  }

  #checkName() {
    const name = this.name.value.trim();
    if (name) return name;
    this.#problem({ title: 'Your Name', text: 'Type your name first. The other racers see it, and the winner\'s name shows at the end.' }, 'name');
    return null;
  }

  #problem(message, part) {
    play('alert');
    this.name.blur();
    this.address.blur();
    this.messageBox.open(message, () => {
      this.select(part);
      if (this.input.device !== 'gamepad') (part === 'name' ? this.name : this.address).focus();
    });
  }
}

function load(key) {
  try {
    return cleanAddress(localStorage.getItem(key) ?? '');
  } catch {
    return '';
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch { /* storage is off */ }
}
