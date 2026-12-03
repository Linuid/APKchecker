// The main menu Play opens, like the game's (its Screens/MainMenu): the camera glides to the board
// on the beach (FrontEndCameraMain) and the buttons spring up from below. This remake
// keeps Back and Quick Race and adds LAN Multiplayer and Online Multiplayer; it has no top bar,
// Daily Reward, Daily Challenge, Split Screen, Championships or Career. The three buttons are the
// game's round ones (UI/Buttons/RoundBig_Flag, 250 x 160, the icon above the name in font Button)
// along the bottom; left and right move between them, as in the game's bottom row. Back sends
// the camera back to the title view at once, as the game does. The camera moves in 0.6 s rather
// than the game's 1 s (the user wants it quick). Quick Race opens the engine class screen; Online
// Multiplayer opens the online screens (online/: the player's name, then a room to race friends
// in), or, if they couldn't load, a message box saying so; LAN Multiplayer the LAN screen (lan/:
// games on the same Wi-Fi), or, where the device can't host or find LAN games (the website), a
// message box saying where it can.
import { lanSupport } from './lan/lan.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const CAMERA_TIME = 0.6;          // the game's is 1 s

export class MainMenuScreen extends MenuScreen {
  constructor(element, input, background, messageBox) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    // the game's bottom-row transitions: Quick Race's, and Championships' for the right-hand button
    const quick = element.querySelector('[data-action="quick-race"]');
    const lan = element.querySelector('[data-action="lan"]');
    const online = element.querySelector('[data-action="online"]');
    this.transitions.push(
      new Transition(quick, { type: 'OffsetBounce', frequency: 3, offset: [-100, 250] }),
      new Transition(lan, { type: 'OffsetBounce', frequency: 3.5, offset: [0, 250] }),
      new Transition(online, { type: 'OffsetBounce', frequency: 3, offset: [100, 250] }),
    );
    this.onQuickRace = null;
    this.onLan = null;
    this.onOnline = null;
    this.add('quickRace', quick, { nav: { right: 'lan' }, press: () => this.open(this.onQuickRace) });
    this.add('lan', lan, { nav: { left: 'quickRace', right: 'online' }, press: () => this.#lan() });
    this.add('online', online, { nav: { left: 'lan' }, press: () => (this.onOnline ? this.open(this.onOnline) : this.#unavailable()) });
    this.first = 'online';        // like the game's rightmost button (Career), the main mode
  }

  /** The camera sets off at once; the buttons come in when `after` (e.g. the title's buttons
   * going) is done. */
  async enter(after) {
    this.background.moveCamera('main', CAMERA_TIME);
    this.background.tips?.next();            // the poster shows a new tip each time
    await after;
    super.enter();
  }

  /** Back: the camera heads for the title at once, while the buttons spring away. */
  async leave(sound = 'back') {
    if (!this.active || this.busy) return;
    this.background.moveCamera('title', CAMERA_TIME);
    await super.leave(sound);
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen;
  }

  #lan() {
    if (!lanSupport()) {
      play('alert');
      this.messageBox.open({
        title: 'LAN Multiplayer',
        text: 'LAN Multiplayer is in the Android and Windows apps: race friends on the same Wi-Fi, no internet needed.',
      }, () => this.select('lan'));
      return;
    }
    if (this.onLan) this.open(this.onLan);
    else this.#unavailable('lan');
  }

  /** The online screens need the game's lists of cars and tracks; without them, a message. */
  #unavailable(part = 'online') {
    play('alert');
    const what = part === 'lan' ? 'LAN Multiplayer' : 'Online Multiplayer';
    this.messageBox.open({ title: 'Not Available', text: `${what} could not load. Reload the page to try again.` }, () => this.select(part));
  }
}
