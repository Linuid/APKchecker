// After the race: the game's post-game HUD (HUDs/QuickRacePostGameHUD) in its two steps, as the
// player wants it in this web version, without coins or tokens.
// 1. Results: the picture darkens (UI/BackgroundDarken), the panel (UI/MessageBoxBack in three
//    slices, 640 x 450 around (540, 340)) springs in with its heading (by the stars earned: "Try
//    Again", "Nicely Done!", "Great Job!", "Excellent!", font Large) between two race icons, and
//    the table (VuRaceResultsTableEntity): a row per racer, 55 apart (UI/Table_Row, the player's
//    UI/Table_Row_selected with yellow text), with place, driver, car and total time. Continue.
// 2. Stars: the table goes; the place ("1" in font Title, "ST" in HUD_Medium) and three empty
//    stars come, and the stars earned (1st place: 3, 2nd: 2, 3rd: 1) light up one by one, half a
//    second apart, each with its sound (UI/Reward_Star1..3). Then Continue, back to the tracks.
// After an online race (results with `online`) it is the room's results: the heading names the
// winner ("Sam Wins!", or "You Win!"), each row has the place, the player's name (an AI racer's
// driver with a small "AI"), the car and the time, or DNF for a car that didn't finish. No stars:
// Continue goes straight back (onDone, to the lobby). Past 6 rows the panel grows taller and the
// rows close up, so all 10 fit.
import { fitText, unit } from './online/fit.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const SUFFIX = { 1: 'ST', 2: 'ND', 3: 'RD' };
const HEADINGS = ['Try Again', 'Nicely Done!', 'Great Job!', 'Excellent!'];   // Results_Heading0..3
const STAR_DELAY = 500;             // Delay03, Delay04, Delay06
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stars for a place in a race (the game's VuStarsEarnedEntity): 3 for 1st down to 1 for 3rd. */
export function starsFor(place) {
  return Math.max(0, 4 - place);
}

/** An online race's heading: "You Win!", or the winner's name, "Sam Wins!" (an AI racer's is its
 * driver's). The winner is a row of the results (or just a name). */
function winnerHeading({ winner, rows }) {
  const row = winner ?? rows[0];
  if (typeof row === 'string') return row ? `${row} Wins!` : 'Race Over';
  if (!row || row.dnf) return 'Race Over';                // nobody finished
  if (row.player) return 'You Win!';
  const name = row.ai || !row.name ? row.driver?.name ?? row.name : row.name;
  return name ? `${name} Wins!` : 'Race Over';
}

/** m:ss.cc, as the results table shows a total time. */
export function raceTime(seconds) {
  const hundredths = Math.round(seconds * 100);
  const m = Math.floor(hundredths / 6000);
  const s = Math.floor((hundredths % 6000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
}

export class ResultsScreen extends MenuScreen {
  constructor(element, input) {
    super(element, input);
    this.onDone = null;
    const $ = (selector) => element.querySelector(selector);
    this.darken = $('.results__darken');
    this.heading = $('.results__heading');
    this.table = $('.results__table');
    this.stars = [...element.querySelectorAll('.results__star')];
    this.placeText = $('.results__place');
    this.tableButton = $('[data-action="continue"]');
    this.starsButton = $('[data-action="continue-stars"]');
    this.parts = [...element.querySelectorAll('.results__panel-part')].map((el) => new Transition(el, { type: 'Boing', frequency: 3 }));
    this.headingIn = new Transition(this.heading, { type: 'Boing', frequency: 3 });
    this.tableIn = new Transition(this.table, { type: 'Boing', frequency: 3 });
    this.tableButtonIn = new Transition(this.tableButton, { type: 'Boing' });
    this.starsButtonIn = new Transition(this.starsButton, { type: 'Boing' });
    this.add('continue', this.tableButton, { press: () => (this.results?.online ? this.#done() : this.#showStars()) });
    this.add('continue-stars', this.starsButton, { press: () => this.#done() });
  }

  ready() {
    return this.active && !this.busy;
  }

  /** results: { rows: [{ driver, car, time, player }], place }; online: { online: true, rows:
   * [{ name, driver, car, time (s, or null), player, dnf, ai }], winner (a row) }. */
  show(results) {
    const online = Boolean(results.online);
    this.results = results;
    this.stage = 'table';
    this.element.hidden = false;
    this.active = true;
    this.busy = false;
    this.element.classList.remove('is-inactive');
    this.element.classList.toggle('is-online', online);
    this.element.classList.toggle('is-long', online && results.rows.length > 6);
    this.table.style.setProperty('--n', String(results.rows.length));
    this.heading.style.fontSize = '';
    this.heading.textContent = online ? winnerHeading(results) : HEADINGS[starsFor(results.place)];
    this.table.replaceChildren(...results.rows.map((row, i) => {
      const tr = document.createElement('div');
      tr.className = `results__row${row.player ? ' is-player' : ''}`;
      tr.style.setProperty('--i', String(i));
      tr.innerHTML = '<span class="results__cell results__cell--place medium-font"></span>'
        + '<span class="results__cell results__cell--driver medium-font"></span>'
        + '<span class="results__cell results__cell--car small-font"></span>'
        + '<span class="results__cell results__cell--time medium-font"></span>';
      const [place, driver, car, time] = tr.children;
      place.textContent = String(i + 1);
      if (online) {
        // the player's name; an AI racer is its driver, with a small "AI"
        driver.textContent = row.ai || !row.name ? row.driver.name : row.name;
        if (row.ai) driver.insertAdjacentHTML('beforeend', '<span class="results__ai small-font">AI</span>');
        time.textContent = row.dnf || row.time == null ? 'DNF' : raceTime(row.time);
      } else {
        driver.textContent = row.driver.name;
        time.textContent = raceTime(row.time);
      }
      car.textContent = row.car.name;
      return tr;
    }));
    this.table.hidden = false;
    this.placeText.hidden = true;
    for (const star of this.stars) {
      star.hidden = true;
      star.classList.remove('is-on');
    }
    this.darken.classList.remove('is-shown');
    void this.darken.offsetWidth;
    this.darken.classList.add('is-shown');
    for (const t of [...this.parts, this.headingIn, this.tableIn, this.tableButtonIn]) {
      t.set(false);
      t.in();
    }
    this.starsButtonIn.set(false);
    this.starsButton.hidden = true;
    this.tableButton.hidden = false;
    this.select('continue');
    if (online) this.#fitNames();
  }

  /** Online the names are the players': the heading shrinks to fit inside the panel's tab (420
   * wide) and each name its cell (180, clear of the car), as the game's Shrink To Fit would. */
  #fitNames() {
    const wide = this.heading.offsetWidth / unit();
    if (wide > 420) this.heading.style.fontSize = `calc(var(--g) * ${(50 * 420 / wide).toFixed(2)})`;
    for (const cell of this.table.querySelectorAll('.results__cell--driver')) fitText(cell, 180);
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (command === 'back') return;             // nothing to go back to: Continue it is
    super.command(command);
  }

  /** The stars step: the table goes, the place and stars come. */
  async #showStars() {
    if (this.stage !== 'table') return;
    this.stage = 'stars';
    this.busy = true;
    play('select');
    this.tableButtonIn.out().then(() => { this.tableButton.hidden = true; });
    this.table.hidden = true;
    const place = this.results.place;
    this.placeText.querySelector('[data-part="number"]').textContent = String(place);
    this.placeText.querySelector('[data-part="suffix"]').textContent = SUFFIX[place] ?? 'TH';
    this.placeText.hidden = false;
    for (const star of this.stars) star.hidden = false;
    const earned = starsFor(place);
    for (let i = 0; i < earned; i++) {
      if (i) await wait(STAR_DELAY);
      this.stars[i].classList.add('is-on');
      play(`star_${i + 1}`);
    }
    await wait(STAR_DELAY * 2);                 // Delay06, then the (coin) reward's Delay01
    this.starsButton.hidden = false;
    this.starsButtonIn.set(false);
    await this.starsButtonIn.in();
    this.busy = false;
    this.select('continue-stars');
  }

  /** Continue: after the stars, or online straight from the table; onDone gets the results. */
  async #done() {
    if (this.stage !== (this.results.online ? 'table' : 'stars')) return;
    this.stage = 'done';
    this.busy = true;
    play('select');
    this.hide();
    this.onDone?.(this.results);
  }

  hide() {
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }
}
