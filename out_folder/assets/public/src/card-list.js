// A row of cards, like the game's VuStageListEntity and VuTrackListEntity (the Quick Race engine
// classes and tracks), read from its code:
// - Layout: card i stands at origin + i * spacing - scroll. As many cards show as fit the
//   screen's width, floor((width - touch width) / spacing) + 1, and that group is centred (the
//   whole row, when every card fits).
// - Left and right move the selection one card (no wrap) and the list scrolls, a spacing at a
//   time, to keep it on screen. The scroll trails its target by the Scroll Lag (0.1 s, the
//   game's critically damped step). A card row can be dragged; letting go snaps to the nearest
//   card, carried on by a quarter of a second of the drag's speed.
// - Confirm, or a click on a card (which selects it first and scrolls to it), chooses the card
//   once the list has settled; a locked card says so instead.
// - Coming in, each card pops up from nothing on the game's damped spring (damping 0.5) after a
//   random delay of up to Max Delay and at a random rate between the Min and Max Angular
//   Frequency; going out, each shrinks away the same way and is gone once it springs past nothing.
// - Dots: when not every card fits, a row of dots, one per card, lit while its card's middle is
//   on screen.
// Positions are in the game's 1080 x 720 layout units; the CSS draws them (see .card-list).
import { play } from './sound.js';

const SCROLL_THRESHOLD = 20;          // layout units a press must move to become a drag
const TWO_PI = Math.PI * 2;

export class CardList {
  /**
   * element: the list's container; items: [{ name, image, locked }].
   * o: { y, spacing, touch, back, image, frame, name, lock: rects [x, y, w, h] from a card's
   * position; nameClass; frameImage, maskImage, lockImage (urls); dots: { rect, spacing } or
   * null; maxDelay, minFrequency, maxFrequency; selected; onChoose(i), onLocked(i) }.
   */
  constructor(element, items, o) {
    this.element = element;
    this.items = items;
    this.o = o;
    this.selected = o.selected ?? 0;
    this.scroll = this.target = this.speed = 0;
    this.drag = null;
    this.pending = -1;                  // a clicked card, chosen once the list settles
    this.phase = null;                  // { dir: 1 in / -1 out, time, cards: [{ delay, omega }] }
    this.enabled = false;
    this.cards = items.map((item, i) => this.#card(item, i));
    this.xs = items.map(() => 0);      // where each card stands now (layout units)
    this.dots = o.dots ? items.map(() => element.appendChild(el('span', 'card-list__dot'))) : [];
    element.addEventListener('pointerdown', (e) => this.#press(e));
    element.addEventListener('pointermove', (e) => this.#move(e));
    for (const type of ['pointerup', 'pointercancel']) element.addEventListener(type, (e) => this.#release(e));
    element.addEventListener('wheel', (e) => {
      if (!this.enabled || !e.deltaY) return;
      this.target = this.#clamp(this.target + Math.sign(e.deltaY) * o.spacing);
    }, { passive: true });
  }

  /** The cards pop in; the list takes input. */
  show() {
    if (!this.fitted) {                          // names wider than their rect shrink (the fonts are in)
      this.fitted = true;
      this.cards.forEach((card) => {
        const name = card.querySelector('.card__name');
        const width = Number(name.style.getPropertyValue('--rw'));
        if (width > 0) shrinkToFit(name, width);
      });
    }
    this.enabled = true;
    this.pending = -1;
    this.drag = null;
    this.#ensureVisible(this.selected, true);
    this.#start(1);
  }

  /** The cards shrink away; resolves when they have gone. */
  hide() {
    this.enabled = false;
    this.#start(-1);
    const longest = Math.max(...this.phase.cards.map((c) => c.delay)) + 0.3;
    return new Promise((resolve) => setTimeout(resolve, longest * 1000));
  }

  /** Keyboard and gamepad: 'left', 'right' or 'confirm'. True when the list used it. */
  command(command) {
    if (!this.enabled) return false;
    if (command === 'left' || command === 'right') {
      this.select(this.selected + (command === 'left' ? -1 : 1), true);
      return true;
    }
    if (command === 'confirm') {
      this.#choose(this.selected);
      return true;
    }
    return false;
  }

  /** Select card i (clamped), with the move sound; scrolls to it when asked. */
  select(i, reveal) {
    i = Math.max(0, Math.min(i, this.items.length - 1));
    if (reveal) this.#ensureVisible(i);
    if (i === this.selected) return;
    this.selected = i;
    play('navigate');
    this.#highlight();
  }

  #card(item, i) {
    const o = this.o;
    const card = el('div', 'card');
    const rect = (part, [x, y, w, h]) => {
      part.style.cssText = `--rx: ${x}; --ry: ${y}; --rw: ${w}; --rh: ${h}`;
      return card.appendChild(part);
    };
    rect(el('span', 'card__back'), o.back);
    const image = rect(el('img', 'card__image'), o.image);
    image.src = item.image;
    image.alt = '';
    // (a url() in a CSS variable resolves against the stylesheet using it, so it gets the full address)
    if (o.maskImage) image.style.setProperty('--mask', `url("${new URL(o.maskImage, document.baseURI).href}")`);
    if (o.frameImage) rect(el('img', 'card__frame'), o.frame).src = o.frameImage;
    const name = rect(el('span', `card__name ${o.nameClass}`), o.name);
    name.textContent = item.name;
    if (item.locked) rect(el('img', 'card__lock'), o.lock).src = o.lockImage;
    // it grows and shrinks about the middle of its touch area
    card.style.transformOrigin = `calc(${o.touch[0] + o.touch[2] / 2} * var(--g)) calc(${o.touch[1] + o.touch[3] / 2} * var(--g))`;
    this.element.appendChild(card);
    return card;
  }

  /** Coming in (dir 1) each card gets a new random delay and rate; going out (-1) it keeps them. */
  #start(dir) {
    const o = this.o;
    const pick = () => ({
      delay: Math.random() * o.maxDelay,
      omega: TWO_PI * (o.minFrequency + Math.random() * Math.max(0, o.maxFrequency - o.minFrequency)),
    });
    const cards = dir > 0 || !this.phase ? this.items.map(pick) : this.phase.cards;
    this.phase = { dir, time: 0, cards };
    if (dir > 0) for (const card of this.cards) card.hidden = false;
    this.#highlight();
    cancelAnimationFrame(this.frame);
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      this.#tick(dt);
      if (this.enabled || this.cards.some((card) => !card.hidden)) this.frame = requestAnimationFrame(tick);
    };
    this.#tick(0);
    this.frame = requestAnimationFrame(tick);
  }

  #tick(dt) {
    const o = this.o;
    const phase = this.phase;
    phase.time += dt;
    // the scroll trails its target (the game's critically damped step)
    this.target = this.#clamp(this.target);
    if (!this.drag) {
      const w = 2 / 0.1;                // Scroll Lag 0.1 s
      const x = w * dt;
      const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const change = this.scroll - this.target;
      const step = (this.speed + w * change) * dt;
      this.speed = (this.speed - w * step) * decay;
      this.scroll = this.target + (change + step) * decay;
    }
    if (this.pending >= 0 && Math.abs(this.target - this.scroll) < 1) {
      const i = this.pending;
      this.pending = -1;
      this.#choose(i);
    }
    const { width, left } = screen();
    const origin = this.#origin(width, left);
    const middle = o.name[0] + o.name[2] / 2;
    this.cards.forEach((card, i) => {
      const x = origin + i * o.spacing - this.scroll;
      this.xs[i] = x;
      const s = springScale(phase.dir, Math.max(0, phase.time - phase.cards[i].delay), phase.cards[i].omega);
      if (phase.dir < 0 && s < 0) card.hidden = true;              // sprung past nothing: gone
      card.style.setProperty('--x', x.toFixed(2));
      card.style.setProperty('--y', o.y);
      card.style.scale = Math.max(0, s).toFixed(4);
      const dot = this.dots[i];
      if (dot) {
        const [dx, dy, dw, dh] = o.dots.rect;
        dot.style.cssText = `--x: ${dx + o.dots.spacing * (i - (this.items.length - 1) / 2)}; --y: ${o.y + dy}; --w: ${dw}; --h: ${dh}; scale: ${Math.max(0, s).toFixed(4)}`;
        dot.hidden = card.hidden || this.#visible(width) >= this.items.length;
        dot.classList.toggle('is-on', x + middle >= left && x + middle <= left + width);
      }
    });
  }

  /** Where card 0 stands (layout units), the visible group centred on the screen. */
  #origin(width, left) {
    const o = this.o;
    const all = (this.items.length - 1) * o.spacing + o.touch[2];
    if (width > all) return left + (width - all) / 2;
    const shown = this.#visible(width);
    return left + (width - ((shown - 1) * o.spacing + o.touch[2])) / 2 - o.touch[0];
  }

  #visible(width = screen().width) {
    return Math.min(Math.floor((width - this.o.touch[2]) / this.o.spacing) + 1, this.items.length);
  }

  #clamp(target) {
    const most = this.o.spacing * (this.items.length - this.#visible());
    return Math.max(0, Math.min(target, Math.max(0, most)));
  }

  /** The target scroll keeps card i on screen, a spacing at a time. */
  #ensureVisible(i, now = false) {
    const shown = this.#visible();
    let first = Math.round(this.target / this.o.spacing);
    if (i < first) first = i;
    else if (i >= first + shown) first = i - shown + 1;
    this.target = this.#clamp(first * this.o.spacing);
    if (now) {
      this.scroll = this.target;
      this.speed = 0;
    }
  }

  #choose(i) {
    if (!this.enabled) return;
    if (this.items[i].locked) this.o.onLocked?.(i);
    else this.o.onChoose?.(i);
  }

  #highlight() {
    this.cards.forEach((card, i) => card.classList.toggle('is-selected', i === this.selected));
  }

  // ---- mouse and touch ----

  #press(e) {
    if (!this.enabled || e.button !== 0) return;
    this.element.setPointerCapture(e.pointerId);
    this.drag = { id: e.pointerId, x: e.clientX, from: this.target, moved: false, moves: [[e.timeStamp, e.clientX]] };
    this.scroll = this.target = this.scroll;          // the list stops under the finger
  }

  /** The card whose touch rect is under a point of the page, or -1. */
  #hit(clientX, clientY) {
    const g = unit();
    const x = 540 + (clientX - innerWidth / 2) / g;         // the page point in layout units
    const y = 360 + (clientY - innerHeight / 2) / g;
    const [tx, ty, tw, th] = this.o.touch;
    return this.cards.findIndex((card, i) => !card.hidden && x >= this.xs[i] + tx && x < this.xs[i] + tx + tw
      && y >= this.o.y + ty && y < this.o.y + ty + th);
  }

  #move(e) {
    const drag = this.drag;
    if (!drag) {                                   // a mouse pointing at a card selects it
      if (this.enabled && e.pointerType === 'mouse') {
        const i = this.#hit(e.clientX, e.clientY);
        if (i >= 0) this.select(i, false);
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = (e.clientX - drag.x) / unit();
    if (!drag.moved && Math.abs(dx) > SCROLL_THRESHOLD) drag.moved = true;
    if (drag.moved) {
      this.target = this.scroll = drag.from - dx;
      drag.moves.push([e.timeStamp, e.clientX]);
      while (drag.moves.length > 2 && e.timeStamp - drag.moves[0][0] > 100) drag.moves.shift();
    }
  }

  #release(e) {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.id) return;
    this.drag = null;
    if (drag.moved) {
      // snap to the nearest card, a quarter of a second of the drag's speed further on
      const [t0, x0] = drag.moves[0];
      const [t1, x1] = drag.moves.at(-1);
      const speed = t1 > t0 ? -(x1 - x0) / unit() / ((t1 - t0) / 1000) : 0;
      this.speed = 0;
      this.target = this.#clamp(Math.round((speed * 0.25 + this.scroll) / this.o.spacing) * this.o.spacing);
      return;
    }
    if (e.type !== 'pointerup') return;
    const i = this.#hit(e.clientX, e.clientY);
    if (i < 0) return;
    this.select(i, true);
    this.pending = i;
  }
}

/** The game's Shrink To Fit: a line of text wider than `width` layout units is drawn smaller
 * (its --fit scale; the CSS applies it). */
export function shrinkToFit(element, width) {
  element.style.setProperty('--fit', '1');
  const wide = element.getBoundingClientRect().width / unit();
  element.style.setProperty('--fit', String(Math.min(1, width / wide)));
}

/** A card's size on the game's damped spring (damping 0.5): from 0 to 1 coming in, 1 to 0 going
 * out, `t` seconds after its delay. */
function springScale(dir, t, omega) {
  const zeta = 0.5;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const rest = Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
  return dir > 0 ? 1 - rest : rest;
}

/** The screen's width and its left edge, in layout units (the layout is centred). */
function screen() {
  const g = unit();
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe')) || 1;
  const width = (innerWidth * safe) / g;
  return { width, left: 540 - width / 2 };
}

/** One layout unit in pixels (as the CSS --g). */
function unit() {
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe')) || 1;
  return Math.min((innerHeight * safe) / 720, (innerWidth * safe) / 1080);
}

function el(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
