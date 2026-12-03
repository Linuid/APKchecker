// The room browser: the public races on the server, live while the Online Multiplayer screen is
// up. A row each, in the game's results rows like the lobby's racers: the host's driver face, the
// room's name, the host's name and the track, the track's picture, how many racers are in (of
// 10), and whether it can be joined: Open, or at half strength Full or Racing.
// - Six rows show at a time; the list scrolls to keep the focused row in view (and with the mouse
//   wheel or a drag), with the game's arrows at the top and bottom while there is more that way.
// - With the focus on the list, up and down move between the rows (UI/Navigate) and A (or a click
//   on a row) joins its room: onJoin(room). A room that can't be joined says why (UI/Alert).
// - While there is nothing to show, a line in the middle says why: looking for races, none open,
//   or the server out of reach.
// Every name goes in as text (textContent): the players choose them.
import { pressable } from '../game-button.js';
import { play } from '../sound.js';
import { fitText, unit } from './fit.js';

const VISIBLE = 6;                  // rows on show at a time
const PITCH = 72;                   // layout units from one row to the next
const DRAG = 20;                    // layout units a press must move to become a drag

export class RoomList {
  /** element: the .room-list panel; garage, tracks, cups: for the faces and track and cup pictures;
   * onJoin(room); onPoint(): a row was pointed at (the screen gives the list the focus); canUse():
   * the screen takes input now. */
  constructor(element, { garage, tracks, cups = [], onJoin, onPoint, canUse }) {
    this.element = element;
    this.garage = garage;
    this.tracks = tracks;
    this.cups = cups;
    this.onJoin = onJoin;
    this.onPoint = onPoint;
    this.canUse = canUse;
    this.rooms = [];
    this.index = 0;                 // the focused row
    this.first = 0;                 // the top row on show
    this.focused = false;           // whether the screen's focus is on the list
    this.inner = element.querySelector('.room-list__rows');
    this.message = element.querySelector('.room-list__message');
    this.up = element.querySelector('.room-list__more--up');
    this.down = element.querySelector('.room-list__more--down');
    this.rows = [];
    this.mask = `url("${new URL('assets/ui/selection_mask_alpha.png', document.baseURI).href}")`;
    element.addEventListener('wheel', (e) => {
      if (!e.deltaY || this.rooms.length <= VISIBLE) return;
      e.preventDefault();
      this.#scrollTo(this.first + Math.sign(e.deltaY));
    }, { passive: false });
    this.#drags();
    this.state('Looking for races...');
  }

  /** The rooms as the server listed them (open ones first). The focus stays on the same room; a
   * room new to the list pops into its row on the game's spring. */
  set(rooms) {
    const code = this.rooms[this.index]?.code;
    const before = new Set(this.rooms.map((r) => r.code));
    this.rooms = rooms;
    const kept = rooms.findIndex((r) => r.code === code);
    this.index = kept >= 0 ? kept : Math.min(this.index, Math.max(0, rooms.length - 1));
    while (this.rows.length < rooms.length) this.rows.push(this.#row(this.rows.length));
    this.rows.forEach((row, i) => {
      row.element.hidden = i >= rooms.length;
      if (i >= rooms.length) return;
      this.#fill(row, rooms[i]);
      if (!before.has(rooms[i].code)) pop(row.element);
    });
    this.message.hidden = rooms.length > 0;
    if (!rooms.length) this.message.textContent = 'No open races right now. Create one and anyone online can join.';
    this.#reveal();
    this.#highlight();
  }

  /** Nothing to list, and why (looking, out of reach...). */
  state(text) {
    this.rooms = [];
    for (const row of this.rows) row.element.hidden = true;
    this.message.hidden = false;
    this.message.textContent = text;
    this.first = 0;
    this.#reveal();
  }

  get room() {
    return this.rooms[this.index] ?? null;
  }

  get count() {
    return this.rooms.length;
  }

  /** The screen's focus comes to the list (true) or leaves it. */
  focus(on) {
    this.focused = on;
    this.#highlight();
  }

  /** Up (-1) or down (1) a row; false at the end (the focus leaves the list). */
  move(step) {
    const next = this.index + step;
    if (next < 0 || next >= this.rooms.length) return false;
    this.index = next;
    play('navigate');
    this.#reveal();
    this.#highlight();
    return true;
  }

  /** A: join the focused room, or UI/Alert if it can't be joined. */
  press() {
    const room = this.room;
    if (!room) return;
    if (!room.open) {
      play('alert');
      return;
    }
    this.onJoin?.(room);
  }

  /** Names shrink to fit their room (once the list is on show). */
  fit() {
    for (const row of this.rows) {
      if (row.element.hidden) continue;
      fitText(row.name, 330);
      fitText(row.detail, 330);
    }
  }

  #row(i) {
    const element = document.createElement('div');
    element.className = 'room-row';
    element.style.setProperty('--i', String(i));
    element.innerHTML = '<img class="room-row__face" alt=""><span class="room-row__name medium-font"></span>'
      + '<span class="room-row__detail small-font"></span><img class="room-row__track" alt="">'
      + '<span class="room-row__players button-font"></span><span class="room-row__state"></span>';
    const [face, name, detail, track, players, state] = element.children;
    track.style.setProperty('--mask', this.mask);
    this.inner.append(element);
    const row = { element, face, name, detail, track, players, state };
    element.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this.dragged || !this.canUse()) return;
      const index = this.rows.indexOf(row);
      this.onPoint?.();
      if (index !== this.index && index < this.rooms.length) {
        this.index = index;
        play('navigate');
        this.#highlight();
      }
    });
    pressable(element, () => {
      if (this.dragged) return;
      this.index = this.rows.indexOf(row);
      this.onPoint?.();
      this.#highlight();
      this.press();
    }, () => this.canUse());
    return row;
  }

  #fill(row, room) {
    const driver = this.garage.drivers.find((d) => d.id === room.hostDriver);
    // a Championship room shows its cup (and which race it is at), a Single Race room its track
    const cup = room.mode === 'cup' ? this.cups.find((c) => c.id === room.cup) : null;
    const track = cup ?? this.tracks.find((t) => t.id === room.track);
    const face = driver ? `assets/${driver.portrait}` : '';
    if (row.face.getAttribute('src') !== face) row.face.src = face;
    row.face.hidden = !driver;
    const picture = track ? `assets/${track.image}` : '';
    if (row.track.getAttribute('src') !== picture) row.track.src = picture;
    row.track.hidden = !track;
    row.name.textContent = room.name;
    const at = cup && room.event ? `, race ${room.event} of ${room.events}` : '';
    row.detail.textContent = track ? `${room.host} · ${track.name}${at}` : room.host;
    row.players.textContent = `${room.players}/${room.max ?? 10}`;
    const state = room.open ? 'Open' : room.phase && room.phase !== 'lobby' ? 'Racing' : room.players >= (room.max ?? 10) ? 'Full' : 'Closed';
    row.state.textContent = state;
    row.element.classList.toggle('is-open', Boolean(room.open));
    row.element.classList.toggle('is-closed', !room.open);
    if (!this.element.closest('[hidden]')) {
      fitText(row.name, 330);
      fitText(row.detail, 330);
    }
  }

  #highlight() {
    this.rows.forEach((row, i) => row.element.classList.toggle('is-focused', this.focused && i === this.index));
  }

  /** The focused row in view: the list scrolls a row at a time. */
  #reveal() {
    if (this.index < this.first) this.first = this.index;
    else if (this.index >= this.first + VISIBLE) this.first = this.index - VISIBLE + 1;
    this.#scrollTo(this.first);
  }

  #scrollTo(first) {
    this.first = Math.max(0, Math.min(first, Math.max(0, this.rooms.length - VISIBLE)));
    this.inner.style.setProperty('--first', String(this.first));
    this.up.hidden = this.first <= 0;
    this.down.hidden = this.first + VISIBLE >= this.rooms.length;
  }

  /** A finger or mouse dragging the list up and down scrolls it, a row at a time. */
  #drags() {
    let drag = null;
    this.element.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, y: e.clientY, first: this.first };
      this.dragged = false;
    });
    this.element.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = (e.clientY - drag.y) / unit();
      if (!this.dragged && Math.abs(moved) > DRAG) {
        this.dragged = true;
        for (const row of this.rows) row.element.classList.remove('is-pressed');
      }
      if (this.dragged) this.#scrollTo(drag.first - Math.round(moved / PITCH));
    });
    const end = () => {
      drag = null;
      setTimeout(() => { this.dragged = false; }, 0);   // after the press it would have been
    };
    this.element.addEventListener('pointerup', end);
    this.element.addEventListener('pointercancel', end);
  }
}

/** A row's pop-in (its CSS .is-new), played again. */
export function pop(element) {
  element.classList.remove('is-new');
  void element.offsetWidth;
  element.classList.add('is-new');
}
