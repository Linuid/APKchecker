// After a race of an online Championship: the game's split screen post-game HUD
// (HUDs/SplitScreenPostGameHUD), laid out and timed as its data has it, in its two steps:
// 1. Race Results: the picture darkens (Background, black at 100/255), a band of UI/Frame_Background
//    (its right quarter, 1080 x 300 across the middle at 200/255) and the panel (UI/MessageBoxBack:
//    140 + 300 + 140 wide, 550 high from (250, 40)) spring in with the cup's name on its tab
//    ([[CHAMP_NAME]], font Large) between two race icons (VuGameTypeImageEntity, UI/SelectionIcons/
//    Event_Race, 110 x 90), the heading "Race Results" and the table (VuSplitScreenResultsTableEntity:
//    rows 520 x 40, 50 apart from (280, 200); place, driver (font Medium), car (Small), and the
//    race's points right-aligned at 780, or DNF), the track's name and "EVENT 2 of 5" under it.
//    Half a second later the track's picture slides in at the left in its frame (DelayElementsLeft
//    0.5; VuEventImageEntity 260 x 250), a second later Continue springs up (DelayResultsButtons).
// 2. Championship Standings: the results go, the heading "Championship Standings", the standings
//    (VuSplitScreenStandingsTableEntity: place, driver, car, the points so far), "Next: <track>" and
//    "EVENT 3 of 5" fade in, the next track's picture slides in at the right (VuNextEventImageEntity),
//    and a second later Leave (at 280) and Continue (at 800, its image mirrored) spring up.
// Online, Continue on the standings tells the server this player is ready for the next race; the
// footer counts down to it and says who the room is still waiting for. The next race's loading
// screen takes over when it starts (main.js). Leave asks the game's question (Quit_MB_Body_SS) and
// leaves the room. After the last race Continue goes on to the podium (main.js: the game goes
// from the last results to its SplitScreen_Podium, whose panel has the final standings); without
// one it shows the final standings here first.
// Past 6 cars (online races have up to 10) the panel grows to 590 high from y 15 and the rows
// close up to 38 apart, so all fit between the heading and the lines under them.
import { fitText } from './online/fit.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const LEFT_DELAY = 500;             // DelayElementsLeft
const BUTTONS_DELAY = 1000;         // DelayResultsButtons, DelayStandingsButtons (VuDelayEntity's default)
// After the last race the game goes from the results straight to the podium (its panel is the
// final standings); true shows this screen's final standings before the podium as well
const FINAL_STANDINGS_FIRST = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CupResultsScreen extends MenuScreen {
  /** confirm: the ConfirmBox (Leave's question); tracks: quick_race.json's; strings: cups.json's. */
  constructor(element, input, confirm, { tracks, strings = {} }) {
    super(element, input);
    this.confirm = confirm;
    this.tracks = tracks;
    this.strings = strings;
    this.onNext = null;             // () => the server hears this player is ready for the next race
    this.onLeave = null;            // () => out of the room (main.js)
    this.onDone = null;             // (shown) => after the last race: the podium, then the lobby
    this.clock = () => Date.now();  // the server's clock (for the next race's countdown)
    this.hosting = () => false;     // whether this device hosts the LAN game (leaving ends it for all)
    this.shown = null;
    this.stage = null;              // 'results' | 'standings' | 'final' | 'waiting' | 'done'
    this.waitingFor = [];           // the names the room still waits for (setWaiting)
    this.ticker = 0;
    this.run = 0;                   // each show()'s number (a timer from an earlier one does nothing)
    const $ = (selector) => element.querySelector(selector);
    this.darken = $('.cup-results__darken');
    this.cupName = $('.cup-results__cup');
    this.status = $('.cup-results__status');
    const part = (name) => {
      const root = $(`[data-part="${name}"]`);
      return {
        root,
        header: root.querySelector('.cup-results__header'),
        table: root.querySelector('.cup-results__table'),
        subA: root.querySelector('.cup-results__sub--a'),
        subB: root.querySelector('.cup-results__sub--b'),
      };
    };
    this.results = part('results');
    this.standings = part('standings');
    this.leftImage = $('.cup-results__event--left img');
    this.rightImage = $('.cup-results__event--right img');
    this.buttons = { continue: $('[data-action="continue"]'), leave: $('[data-action="leave"]'), next: $('[data-action="next"]') };
    // the game's transitions: the panel and the results Boing (3), the standings, band and footer
    // fade, the pictures slide in from 350 off (OffsetBounce 2.5), the buttons Boing (Leave's 4)
    const t = (el, o) => new Transition(el, o);
    this.fx = {
      band: t($('.cup-results__band'), { type: 'Fade' }),
      footer: t($('.cup-results__footer'), { type: 'Fade' }),
      panel: t($('.cup-results__panel'), { type: 'Boing', frequency: 3 }),
      results: t(this.results.root, { type: 'Boing', frequency: 3 }),
      standings: t(this.standings.root, { type: 'Fade' }),
      left: t($('.cup-results__event--left'), { type: 'OffsetBounce', frequency: 2.5, offset: [-350, 0] }),
      right: t($('.cup-results__event--right'), { type: 'OffsetBounce', frequency: 2.5, offset: [350, 0] }),
      continue: t(this.buttons.continue, { type: 'Boing', frequency: 3 }),
      leave: t(this.buttons.leave, { type: 'Boing', frequency: 4 }),
      next: t(this.buttons.next, { type: 'Boing', frequency: 3 }),
    };
    this.add('continue', this.buttons.continue, { press: () => this.#continue() });
    this.add('leave', this.buttons.leave, { nav: { right: 'next' }, press: () => this.#leave() });
    this.add('next', this.buttons.next, { nav: { left: 'leave' }, press: () => this.#next() });
  }

  ready() {
    return this.active && !this.busy && !this.confirm?.isOpen;
  }

  /** shown: { rows: the race's cars in their places [{ name, ai, driver, car, points, dnf,
   * player }], champ: { name, event, events, track, next, final, nextAt, standings: [{ name, ai,
   * driver, car, points, gained, player }] } } (online.js's outcome of a cup race). */
  show(shown) {
    const run = ++this.run;
    this.shown = shown;
    this.stage = 'results';
    this.waitingFor = [];
    this.element.hidden = false;
    this.active = true;
    this.busy = true;
    this.element.classList.remove('is-inactive');
    const champ = shown.champ;
    const count = Math.max(shown.rows.length, champ.standings.length);
    this.element.classList.toggle('is-long', count > 6);
    this.cupName.textContent = champ.name;
    this.cupName.style.fontSize = '';
    // 1. the race's results: the points of each place, DNF for a car out of time
    this.results.header.textContent = this.strings.resultsHeader || 'Race Results';
    this.#table(this.results.table, shown.rows.map((row) => ({ ...row, value: row.dnf ? this.strings.dnf || 'DNF' : String(row.points ?? 0) })));
    this.results.subA.textContent = this.#trackName(champ.track);
    this.results.subB.textContent = this.#event(this.strings.resultsEvent || 'EVENT [[CHAMP_EVENT_NUMBER]] of [[CHAMP_TOTAL_EVENTS]]', champ.event, champ.events);
    this.leftImage.src = this.#trackImage(champ.track);
    // 2. the standings: the points so far, the next race
    this.standings.header.textContent = this.strings.standingsHeader || 'Championship Standings';
    this.#table(this.standings.table, champ.standings.map((row) => ({ ...row, value: String(row.points ?? 0) })));
    if (champ.final) {
      this.standings.subA.textContent = 'Final Standings';
      this.standings.subB.textContent = this.#event(this.strings.resultsEvent || 'EVENT [[CHAMP_EVENT_NUMBER]] of [[CHAMP_TOTAL_EVENTS]]', champ.event, champ.events);
    } else {
      this.standings.subA.textContent = (this.strings.standingsNext || 'Next: [[CHAMP_NEXT_TRACK_NAME]]').replace('[[CHAMP_NEXT_TRACK_NAME]]', this.#trackName(champ.next));
      this.standings.subB.textContent = this.#event(this.strings.standingsEvent || 'EVENT [[CHAMP_NEXT_EVENT_NUMBER]] of [[CHAMP_TOTAL_EVENTS]]', champ.event + 1, champ.events);
      this.rightImage.src = this.#trackImage(champ.next);
    }
    // everything comes in as ShowResults has it
    for (const t of Object.values(this.fx)) t.set(false);
    this.results.root.hidden = false;
    this.standings.root.hidden = true;
    for (const b of Object.values(this.buttons)) b.hidden = true;
    this.status.textContent = '';
    this.darken.classList.remove('is-shown');
    void this.darken.offsetWidth;
    this.darken.classList.add('is-shown');
    for (const name of ['band', 'footer', 'panel', 'results']) this.fx[name].in();
    this.#fit();
    wait(LEFT_DELAY).then(() => run === this.run && this.stage === 'results' && this.fx.left.in());
    wait(BUTTONS_DELAY).then(() => {
      if (run !== this.run || this.stage !== 'results') return;
      this.#showButtons(['continue'], 'continue');
    });
    clearInterval(this.ticker);
    this.ticker = setInterval(() => this.#tick(), 250);
    this.#tick();
  }

  /** Who the room is still waiting for (online.js, from the room's champ.waiting). */
  setWaiting(names) {
    this.waitingFor = names;
    this.#tick();
  }

  /** Straight away (the next race starting, leaving, the connection lost). */
  hide() {
    this.run++;
    clearInterval(this.ticker);
    this.stage = null;
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (this.confirm?.isOpen) {
      this.confirm.command(command);
      return;
    }
    if (command === 'back') {               // B on the standings: Leave (the results: nothing)
      if (this.stage === 'standings' && !this.buttons.leave.hidden) this.#leave();
      return;
    }
    super.command(command);
  }

  // ---- the steps --------------------------------------------------------------------------

  /** Continue on the results: the standings (the next race's), or after the last race the podium
   * (main.js; without one, the final standings first). Continue on the final standings: onDone. */
  async #continue() {
    if (this.stage === 'final') {
      this.#done();
      return;
    }
    if (this.stage !== 'results') return;
    play('select');
    const champ = this.shown.champ;
    if (champ.final && window.bbr?.podium && !FINAL_STANDINGS_FIRST) {
      this.#done(false);
      return;
    }
    this.stage = champ.final ? 'final' : 'standings';
    this.busy = true;
    // Hide Results: the results and the continue button go, the track's picture slides away
    this.fx.continue.out().then(() => { this.buttons.continue.hidden = true; });
    this.fx.left.out();
    this.results.root.hidden = true;
    // ShowStandings
    this.standings.root.hidden = false;
    this.fx.standings.in();
    if (!champ.final) this.fx.right.in();
    this.#fit();
    await wait(BUTTONS_DELAY);
    if (!this.active || this.stage === 'waiting') return;
    if (champ.final) this.#showButtons(['continue'], 'continue');
    else this.#showButtons(['leave', 'next'], 'next');
    this.#tick();
  }

  /** Continue on the standings: ready for the next race (the server starts it once every player is). */
  #next() {
    if (this.stage !== 'standings') return;
    play('select');
    this.stage = 'waiting';
    this.buttons.next.classList.add('is-disabled');
    this.onNext?.();
    this.#tick();
  }

  /** Leave: the game's question (Are You Sure? / Quit_MB_Body_SS), then out of the room; a LAN
   * game's host is asked End the Game? (the game runs on its device). */
  async #leave() {
    if (this.stage !== 'standings' && this.stage !== 'waiting') return;
    play('select');
    const text = (this.strings.quitBody || 'If you quit this championship, you\'ll have to start over from the beginning.\n\nAre you sure you want to quit?')
      .replace(/\n+/g, ' ');
    const yes = await this.confirm.ask(this.hosting() ? { title: 'End the Game?', text: 'Leaving ends the game for everyone in it.' }
      : { title: this.strings.quitHeading || 'Are You Sure?', text });
    if (!this.active) return;
    if (!yes) {
      this.select('leave');
      return;
    }
    this.hide();
    this.onLeave?.();
  }

  #done(sound = true) {
    if (sound) play('select');
    this.stage = 'done';
    this.busy = true;
    clearInterval(this.ticker);
    this.onDone?.(this.shown);
  }

  #showButtons(names, focus) {
    for (const name of names) {
      const button = this.buttons[name];
      button.hidden = false;
      button.classList.remove('is-disabled');
      this.fx[name].set(false);
      this.fx[name].in();
    }
    this.busy = false;
    this.select(focus);
  }

  // ---- what it shows ------------------------------------------------------------------------

  /** The rows: place, the player's name (an AI racer's driver, with a small "AI"), the car, and
   * the value (points, or DNF); this player's row in the highlighted row with yellow letters. */
  #table(table, rows) {
    table.style.setProperty('--n', String(rows.length));
    table.replaceChildren(...rows.map((row, i) => {
      const tr = document.createElement('div');
      tr.className = `cup-results__row${row.player ? ' is-player' : ''}`;
      tr.style.setProperty('--i', String(i));
      tr.innerHTML = '<span class="cup-results__cell cup-results__cell--place medium-font"></span>'
        + '<span class="cup-results__cell cup-results__cell--driver medium-font"></span>'
        + '<span class="cup-results__cell cup-results__cell--car small-font"></span>'
        + '<span class="cup-results__cell cup-results__cell--points medium-font"></span>';
      const [place, driver, car, points] = tr.children;
      place.textContent = String(i + 1);
      driver.textContent = row.ai || !row.name ? row.driver?.name ?? row.name ?? '' : row.name;
      if (row.ai) driver.insertAdjacentHTML('beforeend', '<span class="results__ai small-font">AI</span>');
      car.textContent = row.car?.name ?? '';
      points.textContent = row.value;
      return tr;
    }));
  }

  /** The names and the cup's name shrink to fit (the game's Shrink To Fit). */
  #fit() {
    for (const cell of this.element.querySelectorAll('.cup-results__cell--driver')) fitText(cell, 185);
    for (const cell of this.element.querySelectorAll('.cup-results__cell--car')) fitText(cell, 170);
    for (const sub of this.element.querySelectorAll('.cup-results__sub')) fitText(sub, 540);
    fitText(this.cupName, 400);
  }

  /** The footer's line on the standings: the next race's countdown, and who it waits for. */
  #tick() {
    const champ = this.shown?.champ;
    if (!champ || !this.active || champ.final || (this.stage !== 'standings' && this.stage !== 'waiting')) {
      this.status.textContent = '';
      return;
    }
    const left = champ.nextAt ? Math.max(0, Math.ceil((champ.nextAt - this.clock()) / 1000)) : null;
    const others = this.waitingFor;
    let text;
    if (this.stage === 'waiting') {
      text = others.length ? `Waiting for ${listNames(others)}` : 'Starting the next race...';
      if (others.length && left !== null) text += ` (${left})`;
    } else {
      text = left !== null ? `Next race in ${left}` : '';
    }
    if (this.status.textContent !== text) {
      this.status.textContent = text;
      fitText(this.status, 200);           // between Leave and Continue
    }
  }

  #trackName(id) {
    return this.tracks.find((t) => t.id === id)?.name ?? id ?? '';
  }

  #trackImage(id) {
    const track = this.tracks.find((t) => t.id === id);
    return track ? `assets/${track.image}` : '';
  }

  /** "EVENT 2 of 5" from the game's string. */
  #event(text, number, total) {
    return text.replace(/\[\[CHAMP_(NEXT_)?EVENT_NUMBER\]\]/, String(number)).replace('[[CHAMP_TOTAL_EVENTS]]', String(total));
  }
}

/** "Sam", "Sam and Kim", "Sam, Kim and Alex". */
function listNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}
