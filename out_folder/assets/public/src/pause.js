// The race's pause menu, the game's Screens/Pause: Start (or Esc) during a race opens it over the
// frozen race. Audio and Controls sit above, Resume, Restart and Quit Event below, all the
// game's square buttons (UI/Buttons/SquareA, 180 x 170, its icons, the name below in font
// ButtonBelow) popping in on Boing springs; the race's HUD hides meanwhile. Resume, Start again
// or Back (B, Esc) goes back to the race; Restart runs the same race again; Quit Event asks the
// game's "Are You Sure?" first. Audio and Controls open those settings screens, whose Back comes
// back here.
// Online the race can't stop for one player: the menu opens over the running race, the car
// drives itself meanwhile (the footer says so), Restart isn't there and Quit Event is the game's
// Leave Match.
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

// where the bottom row's buttons stand (the game's; online, with Restart gone, Resume and Leave
// Match stand under Audio and Controls)
const PLACES = { resume: [300, 420], quit: [780, 660] };

export class PauseScreen extends MenuScreen {
  /** confirm: the Yes / No box (online/confirm-box.js), for Quit Event's question. */
  constructor(element, input, confirm) {
    super(element, input);
    this.confirm = confirm;
    this.online = false;
    this.cup = false;                // an online championship's race (pause.show's cup)
    this.lanHost = false;            // a LAN game this device hosts (pause.show's lanHost)
    this.onResume = null;       // () => back to the race
    this.onRestart = null;
    this.onQuit = null;         // () => out of the race (the player said yes)
    this.onAudio = null;
    this.onControls = null;
    const $ = (selector) => element.querySelector(selector);
    this.buttons = {
      audio: $('[data-action="audio"]'),
      controls: $('[data-action="controls"]'),
      resume: $('[data-action="resume"]'),
      restart: $('[data-action="restart"]'),
      quit: $('[data-action="quit"]'),
    };
    this.quitLabel = $('[data-part="quit-label"]');
    this.footer = $('.footer');
    // the game's transitions: Boing at its buttons' own frequencies
    const frequency = { audio: 3, controls: 3.25, resume: 3, restart: 2.5, quit: 3 };
    for (const [name, button] of Object.entries(this.buttons)) {
      this.transitions.push(new Transition(button, { type: 'Boing', frequency: frequency[name] }));
    }
    this.transitions.push(new Transition($('.pause__heading'), { type: 'Boing', frequency: 3 }));
    this.transitions.push(new Transition(this.footer, { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }));
    const restart = () => !this.online;
    this.add('resume', this.buttons.resume, { nav: { right: () => (this.online ? 'quit' : 'restart'), up: 'audio' }, press: () => this.#resume() });
    this.add('restart', this.buttons.restart, { nav: { left: 'resume', right: 'quit', up: 'audio' }, press: () => this.#restart(), enabled: restart });
    this.add('quit', this.buttons.quit, { nav: { left: () => (this.online ? 'resume' : 'restart'), up: 'controls' }, press: () => this.#quit() });
    this.add('audio', this.buttons.audio, { nav: { right: 'controls', down: 'resume' }, press: () => this.open(this.onAudio) });
    this.add('controls', this.buttons.controls, { nav: { left: 'audio', down: 'quit' }, press: () => this.open(this.onControls) });
    this.onBack = () => this.onResume?.();       // Back resumes, as the game's does
    this.first = 'resume';
  }

  /** Opens for the race now: online (it goes on meanwhile) or not; cup: a race of an online
   * championship (leaving it is leaving the cup); lanHost: a LAN game this device hosts (leaving
   * it ends it for everyone). */
  show({ online = false, cup = false, lanHost = false } = {}) {
    this.online = online;
    this.cup = online && cup;
    this.lanHost = online && lanHost;
    this.element.classList.toggle('is-online', online);
    this.buttons.restart.hidden = online;
    this.footer.hidden = !online;
    this.quitLabel.textContent = online ? 'Leave Match' : 'Quit Event';
    for (const name of ['resume', 'quit']) this.buttons[name].style.setProperty('--x', String(PLACES[name][online ? 1 : 0]));
    this.first = 'resume';
    this.enter();
  }

  /** Back from Audio or Controls: the menu again, on the button that went there. */
  comeBack(from) {
    this.first = from;
    this.enter();
    this.first = 'resume';
  }

  ready() {
    return super.ready() && !this.confirm?.isOpen;
  }

  command(command) {
    if (this.confirm?.isOpen) {
      this.confirm.command(command === 'pause' ? 'confirm' : command);
      return;
    }
    if (command === 'pause') {                   // Start again: back to the race
      if (this.ready()) this.#resume();
      return;
    }
    super.command(command);
  }

  #resume() {
    this.leave('select');
  }

  #restart() {
    this.open(this.onRestart);
  }

  /** The game's question first (MessageBox Quit confirmation: Are You Sure?). */
  async #quit() {
    play('select');
    const text = this.lanHost ? 'Leaving ends the game for everyone in it.'
      : this.cup ? 'If you leave, you are out of this championship and your points go with you. The others race on without you.'
      : this.online ? 'Are you sure you want to leave this match? The others race on without you.' : 'Are you sure you want to quit?';
    const yes = this.confirm ? await this.confirm.ask({ title: this.lanHost ? 'End the Game?' : 'Are You Sure?', text }) : true;
    if (!yes) {
      this.select('quit');
      return;
    }
    await this.close();
    this.onQuit?.();
  }
}
