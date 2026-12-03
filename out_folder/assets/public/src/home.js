// The home screen: Settings, WhatsApp, Telegram and Play, like the game's title screen (its
// Screens/Title), with this remake's WhatsApp button where the game has Get Help and a Telegram
// button beside it: each opens the players' group in a new tab, the title screen staying as it is.
// One button is always selected; mouse, keyboard and gamepad all move the same selection.
// As in the game: 0.4 s after the screen appears the logo pops in (a Boing transition), a
// second later the buttons spring up from below (OffsetBounce), and pressing Settings or Play
// springs them all away again. Settings then opens the Settings screen. Play opens the main menu
// straight away (the user wants no waiting): the camera sets off at once and the menu's buttons
// come in as soon as the title's have gone.
import { pressable, tap } from './game-button.js';
import { inApp, SITE, windowsApp } from './net/server-url.js';
import { play } from './sound.js';
import { Transition } from './transition.js';
import { VERSION } from './version.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GROUPS = {
  whatsapp: 'https://chat.whatsapp.com/Kt2xI7wrR9XKrpWmJzUkNr',
  telegram: 'https://t.me/beachbuggyonline',
};
// Each button's transition in the game's title screen: where it springs in from (layout units)
// and how fast. WhatsApp (Get Help's place) doesn't leave the title screen.
const BUTTONS = {
  settings: { offset: [-200, 250], frequency: 3 },
  whatsapp: { offset: [-100, 250], frequency: 3 },
  telegram: { offset: [-50, 250], frequency: 3 },
  play: { offset: [200, 250], frequency: 3 },
};
const DELAY_BEFORE_TITLE = 400;      // ms
const DELAY_BEFORE_BUTTONS = 1000;   // ms, the game's default delay

/** Whether version a (e.g. '1.10') is newer than b ('1.9'): number by number. */
function newer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

export class HomeScreen {
  constructor(element, input, messageBox) {
    this.element = element;
    this.input = input;
    this.messageBox = messageBox;
    this.onSettings = null;
    this.onPlay = null;
    this.logo = new Transition(element.querySelector('.home__logo'), { type: 'Boing', duration: 0.5, damping: 0.3 });
    this.buttons = [...element.querySelectorAll('.game-button')];
    this.transitions = this.buttons.map((b) => new Transition(b, { type: 'OffsetBounce', ...BUTTONS[b.dataset.action] }));
    this.index = this.#find('play');
    this.active = false;
    this.busy = false;
    // the version at the top left, and in the apps the update to a newer one if the site has it
    element.querySelector('.home__version').textContent = `v${VERSION}`;
    this.#offerUpdate(element.querySelector('.home__update'));

    this.buttons.forEach((button, i) => {
      button.addEventListener('pointermove', () => {
        if (this.input.device === 'pointer') this.#move(i);
      });
      button.addEventListener('focus', () => this.select(i));
      pressable(button, () => this.#activate(button), () => this.#ready());
    });
  }

  /** In the Android or Windows app (its game files are the version it was built with): if the live
   * site has a newer version (its version.json), a button under the version takes the player to its
   * download (the system browser gets it; installed over this one it keeps the player's progress).
   * On the website nothing: the page is always the newest. */
  async #offerUpdate(button) {
    if (!button || !inApp()) return;
    try {
      const url = new URL(`version.json?t=${Math.floor(Date.now() / 60000)}`, SITE);
      const site = await (await fetch(url, { cache: 'no-store' })).json();
      const link = windowsApp() ? site.windows : site.android;
      if (!newer(site.version, VERSION) || typeof link !== 'string' || !link.startsWith('https://')) return;
      button.href = link;
      button.textContent = `Update to v${site.version}`;
      if (typeof site.notes === 'string') button.title = site.notes;
      button.addEventListener('click', (e) => {
        e.preventDefault();
        play('select');
        window.open(link, '_blank', 'noopener');       // (as the WhatsApp button: the system browser)
      });
      button.hidden = false;
    } catch { /* offline, or the site doesn't say: no button */ }
  }

  async show() {
    this.element.hidden = false;
    this.#setActive(true);
    this.select(this.index);
    await wait(DELAY_BEFORE_TITLE);
    this.logo.in();
    await wait(DELAY_BEFORE_BUTTONS);
    this.transitions.forEach((t) => t.in());
  }

  /** Back from another screen: the title springs straight back in, with `action`'s button
   * (the one that left) selected. */
  comeBack(action = 'settings') {
    this.#setActive(true);
    this.select(this.#find(action));
    this.#enter();
  }

  select(i) {
    this.index = Math.max(0, Math.min(i, this.buttons.length - 1));
    this.buttons.forEach((b, k) => b.classList.toggle('is-selected', k === this.index));
    if (this.input.device !== 'pointer') this.buttons[this.index].focus({ preventScroll: true });
  }

  command(command) {
    if (!this.active) return;
    if (command === 'left') this.#move(this.index - 1);
    else if (command === 'right') this.#move(this.index + 1);
    else if (command === 'confirm' && this.#ready()) {
      const button = this.buttons[this.index];
      tap(button, () => this.#activate(button));
    }
  }

  /** The player moving the selection: the game's UI/Navigate sound when it lands somewhere new. */
  #move(i) {
    const before = this.index;
    this.select(i);
    if (this.index !== before) play('navigate');
  }

  /** Buttons take presses once they have finished coming in, as in the game. */
  #ready() {
    return this.active && !this.busy && !this.messageBox.isOpen && this.transitions.every((t) => t.state === 'shown');
  }

  async #activate(button) {
    if (!this.#ready()) return;
    this.busy = true;
    play('select');
    const action = button.dataset.action;
    if (action === 'play') {
      // no waiting: the main menu starts now, its buttons once the title's have gone
      this.#setActive(false);
      const { buttons, all } = this.#leave();
      this.onPlay?.(buttons);
      await all;
      this.busy = false;
      return;
    }
    if (action in GROUPS) {
      if (GROUPS[action]) {
        window.open(GROUPS[action], '_blank', 'noopener');
        this.busy = false;
      } else {
        const back = this.index;
        this.messageBox.open({ title: 'Coming Soon', text: 'Our Telegram group opens here soon.' }, () => {
          this.select(back);
          this.busy = false;
        });
      }
      return;
    }
    await this.#leave().all;
    this.#setActive(false);
    this.busy = false;
    this.onSettings?.();
  }

  #enter() {
    this.element.hidden = false;
    this.logo.in();
    this.transitions.forEach((t) => t.in());
  }

  /** Everything springs away; then, as in the game, the title screen isn't drawn at all (its
   * buttons wait just below the menus' area, which a smaller Safe Zone would show).
   * Returns promises: { buttons } gone, and { all } gone. */
  #leave() {
    const buttons = Promise.all(this.transitions.map((t) => t.out()));
    const all = Promise.all([this.logo.out(), buttons]).then(() => { this.element.hidden = true; });
    return { buttons, all };
  }

  #find(action) {
    return this.buttons.findIndex((b) => b.dataset.action === action);
  }

  #setActive(active) {
    this.active = active;
    this.element.classList.toggle('is-inactive', !active);
  }
}
