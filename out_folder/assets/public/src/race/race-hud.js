// The race's HUD, laid out as the game's (UI/HUD_IntroCommon, HUD_StartLights, HUD_RaceElements,
// HUD_PlaceFinish), in its 1080 x 720 layout:
// - intro: black bars over the top and bottom 80 units (100 high, from 20 above the screen)
// - start: "3", "2", "1", ". . .", "Go!!" at (540, 250) in font HUD_Warning
// - racing: PLACE n/6 top left and LAP n/2 top right (fonts HUD_Small, HUD_Big, HUD_Medium,
//   anchored at a ratio of 0.75), and between them the lap line: every driver's face at how far
//   round the lap they are, the player's bigger (60 units) above the line, the others (40) below;
//   the flags at its ends fill in on the first and last lap. A crashed car's face spins (its
//   VuHUDLineMapEntity draw, 0x140113680: Crash Rot Speed, -2 pi rad/s by default, times the car's
//   crash time, which counts from the hit until it is put back on the track): a turn a second,
//   anticlockwise (the draw's y points down)
// - finish: the player's place, big (font HUD_PlaceFinish), springing in at (540, 200); DNF there
//   instead (font HUD_Warning, centred) for a car whose time ran out
// - online, once the first player is home: the seconds left to finish ("0:20" .. "0:01", the
//   split screen HUD's Game Timer, font HUD_Medium), centred on (540, 200) as the Elimination
//   HUD's countdown (anchored top at a ratio of 0.5)
import { Transition } from '../transition.js';

const SUFFIX = { 1: 'ST', 2: 'ND', 3: 'RD' };     // HUD_Place_st, _nd, _rd; the rest _th
const NEWS_TIME = 3000;                            // ms a line of online news stays
const FEED_TIME = 5000;                            // ms a card of the players' news stays
const FEED_MAX = 5;                                // cards at most (the oldest go first): they fit above the bottom
const CRASH_TURN = 360;                            // degrees a second a crashed car's face turns (Crash Rot Speed 2 pi)

export class RaceHud {
  constructor(element) {
    this.element = element;
    const $ = (selector) => element.querySelector(selector);
    this.letterbox = [...element.querySelectorAll('.race-hud__letterbox')];
    this.black = $('.race-hud__fade');
    this.start = $('.race-hud__start');
    this.game = $('.race-hud__game');
    this.place = $('[data-part="place"]');
    this.places = $('[data-part="places"]');
    this.lap = $('[data-part="lap"]');
    this.laps = $('[data-part="laps"]');
    this.line = $('.race-hud__line');
    this.flags = { start: $('[data-part="flag-start"]'), finish: $('[data-part="flag-finish"]') };
    this.labels = { start: $('[data-part="label-start"]'), finish: $('[data-part="label-finish"]') };
    this.finishPlace = $('.race-hud__finish');
    this.finishTransition = new Transition(this.finishPlace, { type: 'Boing', frequency: 3 });
    this.timer = $('.race-hud__timer');
    this.faces = new Map();
    this.news = $('.race-hud__notice');
    this.newsQueue = [];
    this.newsTimer = 0;
    this.feedList = $('.race-feed');
  }

  /** Online: news of another player as a card sliding in on the left, clear of the big place and
   * the countdown: `finish` (with the place it finished in, gold, silver and bronze for the top
   * three) or `left` (the race). Several stack up under each other; each slides away after
   * FEED_TIME, and the ones below move up. */
  feed(racer, kind, place = 0) {
    if (!this.feedList || !racer) return;
    const card = document.createElement('div');
    card.className = `race-feed__card race-feed__card--${kind}${kind === 'finish' && place >= 1 && place <= 3 ? ` race-feed__card--p${place}` : ''}`;
    card.innerHTML = '<img class="race-feed__face" alt=""><span class="race-feed__text"><span class="race-feed__name hud-small-font"></span>'
      + '<span class="race-feed__what small-font"></span></span><span class="race-feed__badge hud-medium-font"></span>';
    card.querySelector('.race-feed__face').src = `assets/${racer.driver.portrait}`;
    card.querySelector('.race-feed__name').textContent = racer.name;
    card.querySelector('.race-feed__what').textContent = kind === 'finish' ? 'Finished' : 'Left the race';
    const badge = card.querySelector('.race-feed__badge');
    if (kind === 'finish' && place >= 1) {
      badge.textContent = String(place);
      badge.append(Object.assign(document.createElement('small'), { textContent: SUFFIX[place] ?? 'TH' }));
    } else {
      badge.remove();
    }
    this.feedList.append(card);
    while (this.feedList.querySelectorAll('.race-feed__card:not(.is-leaving)').length > FEED_MAX) {
      this.#dropCard(this.feedList.querySelector('.race-feed__card:not(.is-leaving)'));
    }
    card.timer = setTimeout(() => this.#dropCard(card), FEED_TIME);
  }

  #dropCard(card) {
    if (!card || card.classList.contains('is-leaving')) return;
    clearTimeout(card.timer);
    card.classList.add('is-leaving');
    card.addEventListener('animationend', (event) => { if (event.target === card) card.remove(); });
    setTimeout(() => card.remove(), 1000);             // (no animation: a hidden HUD, reduced motion)
  }

  #clearFeed() {
    for (const card of this.feedList?.querySelectorAll('.race-feed__card') ?? []) {
      clearTimeout(card.timer);
      card.remove();
    }
  }

  /** Online: a line of news across the top (who left, who finished), each for a few seconds in
   * turn; `hold` keeps it up until the next (e.g. waiting for the others); '' takes it away. */
  notice(text, hold = false) {
    if (!this.news) return;
    if (!text) {
      this.newsQueue = [];
      clearTimeout(this.newsTimer);
      this.newsTimer = 0;
      this.news.classList.remove('is-on');
      this.holding = false;
      return;
    }
    if (this.newsTimer && !this.holding) {
      this.newsQueue.push([text, hold]);
      return;
    }
    clearTimeout(this.newsTimer);
    this.news.textContent = text;
    this.news.classList.add('is-on');
    this.holding = hold;
    this.newsTimer = hold ? -1 : setTimeout(() => {
      this.newsTimer = 0;
      this.news.classList.remove('is-on');
      const next = this.newsQueue.shift();
      if (next) setTimeout(() => this.notice(...next), 300);
    }, NEWS_TIME);
  }

  /** Up for a race: the lap line gets a face for each racer. */
  show(racers, laps) {
    this.element.hidden = false;
    this.#clearFeed();
    this.game.hidden = true;
    this.finishTransition.set(false);
    this.dnfTimer(null);
    this.start.textContent = '';
    this.line.querySelectorAll('.race-hud__face').forEach((face) => face.remove());
    this.faces.clear();
    for (const racer of racers) {
      const face = document.createElement('img');
      face.className = `race-hud__face${racer.player ? ' race-hud__face--player' : ''}`;
      face.src = `assets/${racer.driver.portrait}`;
      face.alt = '';
      this.line.append(face);
      this.faces.set(racer, face);
    }
    const player = racers.find((r) => r.player);
    if (player) this.line.append(this.faces.get(player));      // the player's face on top
    this.laps.textContent = `/${laps}`;
  }

  hide() {
    this.element.hidden = true;
    this.notice('');
    this.#clearFeed();
  }

  /** A racer out of the race (online: its player left): its face off the lap line. */
  remove(racer) {
    this.faces.get(racer)?.remove();
    this.faces.delete(racer);
  }

  intro(on) {
    for (const bar of this.letterbox) bar.hidden = !on;
    if (!on) this.fade(0);
  }

  /** The intro's fade to black: 0 clear, 1 black. */
  fade(amount) {
    this.black.style.opacity = String(amount);
  }

  /** PLACE, LAP and the lap line on (during the race) or off. */
  playing(on) {
    this.game.hidden = !on;
  }

  countdown(text) {
    if (this.start.textContent !== text) this.start.textContent = text;
  }

  /** place: 1..; racers: [{ racer, lapShare (0..1 round this lap), lap, crash (s since it crashed; 0: not) }]. */
  update(place, count, lap, laps, racers) {
    this.place.textContent = String(place);
    this.places.textContent = `/${count}`;
    this.lap.textContent = String(lap);
    this.laps.textContent = `/${laps}`;
    this.flags.start.classList.toggle('is-full', lap === 1);
    this.labels.start.hidden = lap !== 1;
    this.flags.finish.classList.toggle('is-full', lap === laps);
    this.labels.finish.hidden = lap !== laps;
    const playerLap = racers.find((r) => r.racer.player)?.lap ?? 0;
    for (const { racer, lapShare, lap: onLap, crash = 0 } of racers) {
      const face = this.faces.get(racer);
      if (!face) continue;
      face.style.setProperty('--share', Math.max(0, Math.min(1, onLap < 0 ? 0 : lapShare)).toFixed(4));
      face.classList.toggle('is-other-lap', onLap !== playerLap);   // the game's Different Lap Color
      const turn = crash > 0 ? `${(-(crash * CRASH_TURN) % 360).toFixed(1)}deg` : '';
      if (face.style.rotate !== turn) face.style.rotate = turn;      // crashed: spinning
    }
  }

  /** The player's place at the finish, big; 'DNF': out of time (the game's GamePlace DNF). */
  finish(place) {
    const dnf = place === 'DNF';
    const number = this.finishPlace.querySelector('[data-part="finish-number"]');
    const suffix = this.finishPlace.querySelector('[data-part="finish-suffix"]');
    number.hidden = suffix.hidden = dnf;
    this.finishPlace.querySelector('[data-part="finish-dnf"]').hidden = !dnf;
    if (!dnf) {
      number.textContent = String(place);
      suffix.textContent = SUFFIX[place] ?? 'TH';
    }
    this.finishTransition.set(false);
    this.finishTransition.in();
  }

  /** Online: the seconds the player has left to finish, as the game's Game Timer shows them
   * (minutes:seconds, the exe's time format 2), or null: none. */
  dnfTimer(seconds) {
    if (!this.timer) return;
    const text = seconds === null ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (this.timer.textContent !== text) this.timer.textContent = text;
    this.timer.hidden = !text;
  }
}
