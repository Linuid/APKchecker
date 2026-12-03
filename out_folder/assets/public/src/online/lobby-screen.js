// The lobby: the room a race is set up in, before it starts. Laid out and animated like the
// game's own menus, over the Quick Race screens' sky:
// - The room's name, big, at the top; under it its code (to give friends) and whether it is
//   Public (in the room list) or Private (the code only). Copy Link copies the page's address with
//   ?room=CODE, which opens the Online Multiplayer screen with the code filled in. The host's
//   Room button (the gear, top right) renames the room and makes it public or private
//   (room-box.js).
// - The racers, a row each (up to 10, drivers may repeat), in the game's results rows: the driver's
//   face, the name, the car, a tick once ready and the host's badge; this player's row in the
//   game's highlighted row with yellow letters, like the results. The host has an X (the game's
//   square button, in red) on every other racer's row: "Remove Racer?", then that racer is out
//   of the room (and can't join it again for a minute: server/online.js kick).
// - The track, on a Quick Race track card: the host goes through the 15 tracks with left and right
//   (or the card's arrows); the others see the host's choice. The host's AI Racers check box
//   fills the race up to 6 cars with AI drivers.
// - Single Race or Championship (the host's switch above the card, the game's UI/Button_Switch):
//   a championship is one of the game's six split screen cups (ui/cups.json), shown on the Choose
//   Championship screen's card (its picture, its name on the tab, its number of races under it);
//   the host goes through the cups with left and right, or presses the card for the Choose
//   Championship screen itself (online/cup-select.js). While a cup is on, the hint says which race.
// - Choose Car opens the car select (in its online mode), then comes back here.
// - Ready (or, for the host, Start Race, which waits for everyone else to be ready and says who
//   isn't) and the footer's hint of what happens next. News (a racer joining or leaving, a new
//   host, the link copied) shows in the footer for a moment, in yellow, rather than over the
//   code.
// - Back asks "Leave the Room?" first.
// - A LAN game's lobby (setLan): the host's address in place of the code (players whose router
//   doesn't pass the games' broadcasts on type it in), no Public or Private, Copy Link or Room
//   button; the host's Back asks "End the Game?" (the game runs on the host's device).
// Everything here follows the room as the server sends it (update); what the player does goes
// straight to the server (the NetClient `net`) or, for the screens around it, to online.js.
import { saveChoices } from '../choices.js';
import { CheckBox, SwitchBox } from '../controls.js';
import { pressable } from '../game-button.js';
import { MenuScreen } from '../menu-screen.js';
import { play } from '../sound.js';
import { Transition } from '../transition.js';
import { fitFont, fitText, nameList } from './fit.js';
import { pop } from './room-list.js';
import { siteUrl } from '../net/server-url.js';

export const MAX_PLAYERS = 10;              // one for each of the game's drivers
const NOTICE_TIME = 3000;                   // ms a piece of news stays in the footer

export class LobbyScreen extends MenuScreen {
  /** confirm: the ConfirmBox for Leave; garage: ui/garage.json; tracks: quick_race.json's;
   * cups: ui/cups.json's cups ([] without it); keyboard, roomBox: the on-screen keyboard and the
   * RoomBox (the host's Room Settings). */
  constructor(element, input, background, messageBox, confirm, { garage, tracks, cups = [], keyboard, roomBox }) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    this.confirm = confirm;
    this.keyboard = keyboard;
    this.roomBox = roomBox;
    this.garage = garage;
    this.tracks = tracks;
    this.cups = cups;
    this.news = null;               // the footer's news for now (notice), or null: its hint
    this.newsTimer = 0;
    this.onLeave = null;
    this.onChooseCar = null;
    this.onChooseCup = null;        // the host's press on the cup's card: Choose Championship
    this.net = null;
    this.room = null;
    this.me = null;
    this.pendingTrack = null;       // the host's latest pick, until the room has it
    this.pendingAi = null;
    this.pendingReady = null;
    this.pendingMode = null;
    this.pendingCup = null;
    this.seen = null;               // the racers shown so far (a new one pops into its row)
    this.starting = false;          // Start Race pressed: waiting for the server's race
    this.lan = null;                // a LAN game: { hosting, address }
    const $ = (selector) => element.querySelector(selector);
    this.title = $('.lobby__title');
    this.codeLabel = $('.lobby__sub .small-font');
    this.code = $('.lobby__code');
    this.visibility = $('.lobby__visibility');
    this.hint = $('.footer-text');
    // the drivers' faces ready before a row shows one (like every screen's pictures)
    this.faces = garage.drivers.map((d) => Object.assign(new Image(), { src: `assets/${d.portrait}` }));
    this.cupImages = cups.map((c) => Object.assign(new Image(), { src: `assets/${c.image}` }));   // (the cups' too)
    const list = $('.lobby__rows');
    this.rows = Array.from({ length: MAX_PLAYERS }, (_, i) => {
      const row = document.createElement('div');
      row.className = 'lobby__row is-empty';
      row.style.setProperty('--i', String(i));
      row.innerHTML = '<img class="lobby__face" alt="" hidden><span class="lobby__name medium-font"></span>'
        + '<span class="lobby__car small-font"></span><span class="lobby__tick"></span><span class="lobby__host host-font">Host</span>'
        + '<button class="lobby__kick" aria-label="Remove this racer" tabindex="-1"><span class="lobby__kick-image"></span></button>';
      list.append(row);
      const [face, name, car] = row.children;
      return { row, face, name, car, kick: row.querySelector('.lobby__kick') };
    });
    // the track (or cup) card, and the host's arrows on it; a press on a cup's card opens Choose
    // Championship (the host's)
    this.card = $('[data-part="track"]');
    this.trackImage = $('.lobby__track-image');
    this.trackName = $('.lobby__track-name');
    this.cardNote = $('.lobby__card-note');
    this.trackImage.style.setProperty('--mask', `url("${new URL('assets/ui/selection_mask_alpha.png', document.baseURI).href}")`);
    pressable($('.lobby__arrow--left'), () => this.#stepTrack(-1), () => this.#isHost() && this.ready());
    pressable($('.lobby__arrow--right'), () => this.#stepTrack(1), () => this.#isHost() && this.ready());
    pressable($('.lobby__card'), () => this.#chooseCup(), () => this.#isHost() && this.ready() && this.#mode() === 'cup');
    this.trackControl = {
      enabled: true,
      left: () => this.#stepTrack(-1),
      right: () => this.#stepTrack(1),
      confirm: () => this.#chooseCup(),
      sync: () => this.#showTrack(),
    };
    // Single Race or Championship (only with the cups there)
    this.modePart = $('[data-part="mode"]');
    this.modePart.hidden = !this.cups.length;
    this.element.classList.toggle('has-cups', this.cups.length > 0);
    this.mode = new SwitchBox(this.modePart, {
      get: () => (this.#mode() === 'cup' ? 1 : 0),
      set: (value) => this.#setMode(value ? 'cup' : 'race'),
      min: 0,
      max: 1,
      labels: ['Single Race', 'Championship'],
      canUse: () => this.#isHost() && this.ready() && this.room?.phase === 'lobby',
    });
    this.ai = new CheckBox($('[data-part="ai"]'), {
      get: () => this.pendingAi ?? this.room?.ai ?? true,
      set: (on) => this.#setAi(on),
      canUse: () => this.#isHost() && this.ready(),
    });
    this.go = $('[data-action="go"]');
    this.goLabel = this.go.querySelector('.game-button__label');
    const copy = $('[data-action="copy"]');
    const car = $('[data-action="car"]');
    const settings = $('[data-action="room"]');
    this.carButton = car;
    this.copyButton = copy;
    this.roomButton = settings;
    // the name, code, panel and card pop in (Boing), the buttons spring up like the main menu's,
    // the Room button slides in from the right like Back from the left, the footer comes up
    for (const part of element.querySelectorAll('.lobby__title, .lobby__sub, .lobby__panel, .lobby__track, .lobby__mode')) {
      this.transitions.push(new Transition(part, { type: 'Boing', frequency: 3 }));
    }
    this.transitions.push(
      new Transition(copy, { type: 'Boing', frequency: 3 }),
      new Transition(settings, { type: 'OffsetBounce', frequency: 3, damping: 0.6, offset: [200, 0] }),
      new Transition(car, { type: 'OffsetBounce', frequency: 3, offset: [-100, 250] }),
      new Transition($('[data-part="ai"]'), { type: 'OffsetBounce', frequency: 4, offset: [0, 250] }),
      new Transition(this.go, { type: 'OffsetBounce', frequency: 3, offset: [100, 250] }),
      new Transition($('.footer'), { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }),
    );
    const host = () => this.#isHost();
    const top = () => (this.cups.length ? 'mode' : 'track');       // the host's first part under Copy Link
    this.add('copy', copy, { nav: { down: () => (host() ? top() : 'go'), right: () => (host() ? 'room' : null) }, press: () => this.#copy(), enabled: () => !this.lan });
    this.add('room', settings, { nav: { left: 'copy', down: top }, press: () => this.#roomSettings(), enabled: () => host() && !this.lan });
    this.add('mode', this.modePart, { nav: { up: 'copy', down: 'track' }, control: this.mode, enabled: () => host() && this.cups.length > 0 });
    this.add('track', this.card, { nav: { up: top, down: 'go' }, control: this.trackControl, enabled: host });
    this.add('car', car, { nav: { right: () => (host() ? 'ai' : 'go'), up: () => (host() ? this.#kickNear(MAX_PLAYERS, -1) ?? 'track' : 'copy') }, press: () => this.#chooseCar() });
    this.add('ai', $('[data-part="ai"]'), { nav: { left: 'car', right: 'go', up: 'track' }, control: this.ai, enabled: host });
    this.add('go', this.go, { nav: { left: () => (host() ? 'ai' : 'car'), up: () => (host() ? 'track' : 'copy') }, press: () => this.#go() });
    // the host's X on each other racer's row: up and down along them, Copy Link above, Choose Car below
    this.rows.forEach((r, i) => {
      this.add(`kick${i}`, r.kick, {
        nav: { up: () => this.#kickNear(i, -1) ?? 'copy', down: () => this.#kickNear(i, 1) ?? 'car', right: 'track' },
        press: () => this.#kick(i),
        enabled: () => this.#canKick(i),
      });
    });
  }

  /** A LAN game's lobby ({ hosting: this device hosts it, address: the host's, as shown }) or an
   * online room's (null), for the next enter. */
  setLan(lan) {
    this.lan = lan;
    this.copyButton.hidden = Boolean(lan);
    this.roomButton.hidden = Boolean(lan);
    this.codeLabel.textContent = lan ? 'Host Address' : 'Room Code';
    this.element.classList.toggle('is-lan', Boolean(lan));
  }

  /** Opens on the room `net` is in, with the focus on `focus` ('car', 'go'...). */
  enter(net, focus = 'car') {
    this.net = net;
    this.me = net.id;
    this.starting = false;
    this.first = focus;
    this.room = null;
    this.pendingTrack = this.pendingAi = this.pendingReady = this.pendingMode = this.pendingCup = null;
    this.news = null;
    this.seen = null;
    clearTimeout(this.newsTimer);
    this.update(net.room);
    super.enter();
    this.background.moveCamera('quickRace', 0);           // the Quick Race screens' sky
    this.#fit();
  }

  /** Straight away, without the way out (the race starting, the connection lost). */
  hide() {
    this.confirm.dismiss();
    this.roomBox.dismiss();
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen && !this.confirm.isOpen && !this.roomBox.isOpen && !this.keyboard.isOpen;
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
    if (this.confirm.isOpen) {
      this.confirm.command(command);
      return;
    }
    super.command(command);
  }

  /** Back: "Leave the Room?" first; Yes leaves (online.js takes it from there). */
  async leave(sound = 'back') {
    if (!this.ready()) return;
    play(sound);
    const others = (this.room?.players.length ?? 1) > 1;
    const yes = await this.confirm.ask(this.lan?.hosting ? { title: 'End the Game?', text: 'Leaving ends the game for everyone in it.' } : {
      title: 'Leave the Room?',
      text: this.lan ? 'You can join again from LAN Multiplayer while it is open.'
        : this.#isHost() && others ? 'You are the host: another racer will take the room over.'
        : `You can come back with its code, ${this.room?.code ?? ''}, while it is open.`,
    });
    if (!this.active) return;
    if (!yes) {
      this.select(this.focused);
      return;
    }
    await this.close();
    this.onLeave?.();
  }

  /** The room as the server sent it: everything on screen follows it. */
  update(room) {
    if (!room) return;
    this.room = room;
    if (this.pendingTrack === room.track) this.pendingTrack = null;
    if (this.pendingAi === room.ai) this.pendingAi = null;
    if (this.pendingMode === room.mode) this.pendingMode = null;
    if (this.pendingCup === room.cup) this.pendingCup = null;
    const me = this.#me();
    if (this.pendingReady === me?.ready) this.pendingReady = null;
    if (room.phase !== 'lobby') this.pendingReady = null;
    this.code.textContent = this.lan ? this.lan.address : room.code;
    this.element.classList.toggle('is-host', this.#isHost());
    this.#showRoom();
    this.#players();
    this.#showTrack();
    this.mode.sync();
    this.ai.sync();
    this.#showGo();
    // lost the host's parts (can't happen, but the focus mustn't stay on them)
    if (this.active && !this.items.get(this.focused)?.enabled()) this.select('go');
  }

  // ---- what's shown ---------------------------------------------------------------------

  #me() {
    return this.room?.players.find((p) => p.id === this.me) ?? null;
  }

  #isHost() {
    return Boolean(this.room && this.room.host === this.me);
  }

  /** The players still to get ready (the host counts as ready). */
  #waiting() {
    return (this.room?.players ?? []).filter((p) => p.id !== this.room.host && !p.ready);
  }

  /** Whether the host may take the racer on row i out: another racer's, in the lobby. */
  #canKick(i) {
    const p = this.room?.players[i];
    return Boolean(p) && this.#isHost() && this.room.phase === 'lobby' && p.id !== this.me;
  }

  /** The next X from row i going up (step -1) or down (1), or null. */
  #kickNear(i, step) {
    for (let j = i + step; j >= 0 && j < MAX_PLAYERS; j += step) if (this.#canKick(j)) return `kick${j}`;
    return null;
  }

  #players() {
    const players = this.room.players;
    const seen = this.seen;                     // (null on opening: nobody pops in then)
    this.seen = new Set(players.map((p) => p.id));
    this.rows.forEach((r, i) => {
      const p = players[i];
      if (p && seen && !seen.has(p.id)) pop(r.row);           // a racer who just came in
      r.row.classList.toggle('is-empty', !p);
      r.row.classList.toggle('is-me', p?.id === this.me);
      r.row.classList.toggle('is-host', Boolean(p) && p.id === this.room.host);
      const ready = p && p.id !== this.room.host && (p.id === this.me ? this.pendingReady ?? p.ready : p.ready);
      r.row.classList.toggle('is-ready', Boolean(ready));
      r.row.classList.toggle('is-away', p?.connected === false);
      r.row.classList.toggle('can-kick', this.#canKick(i));
      if (!p) {
        r.face.hidden = true;
        r.name.textContent = '';
        r.car.textContent = '';
        return;
      }
      const driver = this.garage.drivers.find((d) => d.id === p.choice?.driver);
      const car = this.garage.cars.find((c) => c.id === p.choice?.car);
      const face = driver ? `assets/${driver.portrait}` : '';
      if (r.face.getAttribute('src') !== face) r.face.src = face;
      r.face.hidden = !driver;
      r.face.alt = driver?.name ?? '';
      r.name.textContent = p.name;
      r.car.textContent = car?.name ?? '';
    });
    if (!this.element.hidden) this.#fitRows();
  }

  /** The room's name (big), and Public or Private beside its code. */
  #showRoom() {
    const name = this.room.name || `Room ${this.room.code}`;
    if (this.title.textContent !== name) {
      this.title.textContent = name;
      if (!this.element.hidden) fitFont(this.title, 520, 60);
    }
    const open = this.room.public !== false;
    this.visibility.textContent = this.lan ? '' : open ? 'Public' : 'Private';
    this.visibility.classList.toggle('is-private', !open && !this.lan);
  }

  #fit() {
    this.#fitRows();
    fitFont(this.title, 520, 60);
    fitText(this.trackName, 255);
    fitText(this.hint, 1000);
  }

  #fitRows() {
    for (const r of this.rows) {
      fitText(r.name, 250);
      fitText(r.car, 175);
    }
  }

  #track() {
    const id = this.pendingTrack ?? this.room?.track;
    return this.tracks.find((t) => t.id === id) ?? this.tracks[0];
  }

  /** 'race' (Single Race) or 'cup' (Championship), as the host last set it. */
  #mode() {
    return this.cups.length ? this.pendingMode ?? this.room?.mode ?? 'race' : 'race';
  }

  /** The cup chosen (a cups.json entry). */
  #cup() {
    const id = this.pendingCup ?? this.room?.cup;
    return this.cups.find((c) => c.id === id) ?? this.cups[0] ?? null;
  }

  /** The card: the track's (Single Race), or the cup's with its number of races (Championship). */
  #showTrack() {
    const cup = this.#mode() === 'cup' ? this.#cup() : null;
    const shown = cup ?? this.#track();
    const image = `assets/${shown.image}`;
    if (this.trackImage.getAttribute('src') !== image) this.trackImage.src = image;
    this.trackName.textContent = shown.name;
    this.cardNote.textContent = cup ? `${cup.events.length} Races` : '';
    this.card.classList.toggle('is-cup', Boolean(cup));
    if (!this.element.hidden) fitText(this.trackName, 255);
  }

  /** Ready or Start Race, and the footer's hint of what's next. */
  #showGo() {
    const host = this.#isHost();
    const me = this.#me();
    const ready = this.pendingReady ?? me?.ready ?? false;
    const waiting = this.#waiting();
    const lobby = this.room.phase === 'lobby';
    const cup = this.#mode() === 'cup' ? this.#cup() : null;
    const what = cup ? `the ${cup.name}` : 'the race';       // what Start starts
    const champ = this.room.champ;
    this.goLabel.textContent = host ? (cup ? 'Start Cup' : 'Start Race') : 'Ready';
    this.go.classList.toggle('is-ticked', !host && ready);
    this.go.classList.toggle('is-disabled', !lobby || (host && (waiting.length > 0 || this.starting)));
    this.carButton.classList.toggle('is-disabled', !lobby);
    this.modePart.classList.toggle('is-disabled', !lobby);
    let hint;
    if (!lobby && champ) hint = `The ${champ.name} is on: race ${champ.event} of ${champ.events}. You will be in the next one.`;
    else if (!lobby) hint = 'A race is on in this room. You will be in the next one.';
    else if (this.starting) hint = cup ? `Starting the ${cup.name}...` : 'Starting the race...';
    else if (host && this.room.players.length === 1 && this.lan) {
      hint = `Players on the same Wi-Fi can join from LAN Multiplayer. Start ${what} whenever you like.`;
    }
    else if (host && this.room.players.length === 1) {
      hint = this.room.public !== false ? `Racers online can join from the room list, or share the code. Start ${what} whenever you like.`
        : `Share the code or link with your friends, or start ${what} on your own.`;
    }
    else if (host) hint = waiting.length ? `Waiting for ${nameList(waiting.map((p) => p.name))} to be ready.` : `Everyone is ready: start ${what}!`;
    else if (ready) hint = `Ready! Waiting for ${this.#hostName()} to start ${what}.`;
    else if (cup) hint = `${this.#hostName()} picked the ${cup.name}: ${cup.events.length} races. Choose your car, then get ready.`;
    else hint = 'Choose your car, then get ready.';
    const text = this.news ?? hint;
    this.hint.classList.toggle('is-news', Boolean(this.news));
    if (this.hint.textContent !== text) {
      this.hint.textContent = text;
      if (!this.element.hidden) fitText(this.hint, 1000);
    }
  }

  /** News for a moment in the footer, in yellow (a racer joined or left, a new host, the link
   * copied), then the hint again. */
  notice(text) {
    this.news = text;
    clearTimeout(this.newsTimer);
    this.newsTimer = setTimeout(() => {
      this.news = null;
      if (this.room) this.#showGo();
    }, NOTICE_TIME);
    this.hint.classList.remove('is-news');                  // (so its pop plays again)
    void this.hint.offsetWidth;
    if (this.room) this.#showGo();
  }

  #hostName() {
    return this.room.players.find((p) => p.id === this.room.host)?.name ?? 'the host';
  }

  // ---- what the player does -------------------------------------------------------------

  /** The host's left or right on the card: the next track (or cup) at once, the room follows. */
  #stepTrack(step) {
    if (!this.#isHost() || this.room.phase !== 'lobby') return;
    play('navigate');
    if (this.#mode() === 'cup') {
      const i = this.cups.indexOf(this.#cup());
      this.pickCup(this.cups[(i + step + this.cups.length) % this.cups.length].id);
      return;
    }
    const i = this.tracks.indexOf(this.#track());
    const next = this.tracks[(i + step + this.tracks.length) % this.tracks.length];
    this.pendingTrack = next.id;
    this.#showTrack();
    this.net.setTrack(next.id);
  }

  /** The host's cup (from the card's arrows or Choose Championship): shown at once, the room
   * follows; remembered for the host's next room. */
  pickCup(id) {
    if (!this.#isHost() || !this.cups.some((c) => c.id === id)) return;
    this.pendingCup = id;
    this.#showTrack();
    this.#showGo();
    this.net.setMode('cup', id);
    saveChoices({ onlineMode: 'cup', onlineCup: id });
  }

  /** The host's switch: Single Race or Championship (remembered too). */
  #setMode(mode) {
    if (!this.#isHost() || this.room?.phase !== 'lobby' || mode === this.#mode()) return;
    this.pendingMode = mode;
    this.#showTrack();
    this.#showGo();
    this.net.setMode(mode, mode === 'cup' ? this.#cup()?.id : undefined);
    saveChoices({ onlineMode: mode });
  }

  /** The host's press on a cup's card: the Choose Championship screen (online.js), then back here. */
  #chooseCup() {
    if (!this.#isHost() || this.#mode() !== 'cup' || this.room?.phase !== 'lobby' || !this.ready()) return;
    this.open(() => this.onChooseCup?.(this.#cup()?.id));
  }

  #setAi(on) {
    if (!this.#isHost()) return;
    this.pendingAi = on;
    this.net.setAi(on);
  }

  /** The host's Room button: the room's name and Public (room-box.js), then to the server. */
  async #roomSettings() {
    if (!this.#isHost()) return;
    play('select');
    const room = await this.roomBox.ask({
      title: 'Room Settings',
      action: 'Save',
      name: this.room.name ?? '',
      public: this.room.public !== false,
      fallback: this.room.name ?? '',
    });
    if (!this.active) return;
    this.select('room');
    if (!room || !this.#isHost()) return;
    if (room.name !== this.room.name || room.public !== (this.room.public !== false)) {
      this.net.setRoom({ name: room.name, public: room.public });
    }
  }

  async #copy() {
    play('select');
    const link = joinLink(this.room.code);
    this.notice(await copyText(link) ? 'Link copied! Send it to your friends.' : `Share this link: ${link}`);
  }

  #chooseCar() {
    if (this.room.phase !== 'lobby') {
      play('alert');
      return;
    }
    this.open(() => this.onChooseCar?.());
  }

  /** The host's X on a racer's row: "Remove Racer?", then that racer out of the room. */
  async #kick(i) {
    const p = this.room?.players[i];
    if (!p || !this.#canKick(i) || !this.ready()) return;
    play('select');
    const yes = await this.confirm.ask({
      title: 'Remove Racer?',
      text: `${p.name} leaves the room, and can't join it again for a minute.`,
    });
    if (!this.active) return;
    if (yes && this.#isHost() && this.room.phase === 'lobby' && this.room.players.some((q) => q.id === p.id)) this.net.kick(p.id);
    this.select(this.#canKick(i) ? `kick${i}` : this.#kickNear(i, -1) ?? 'car');
  }

  /** Ready (on and off, like a check box: UI/Select, UI/Back), or the host's Start Race. */
  #go() {
    if (this.room.phase !== 'lobby' || this.starting) {
      play('alert');
      return;
    }
    if (!this.#isHost()) {
      const ready = !(this.pendingReady ?? this.#me()?.ready ?? false);
      play(ready ? 'select' : 'back');
      this.pendingReady = ready;
      this.net.ready(ready);
      this.#players();
      this.#showGo();
      return;
    }
    const waiting = this.#waiting();
    if (waiting.length) {
      play('alert');
      const names = nameList(waiting.map((p) => p.name));
      this.messageBox.open({ title: 'Not Ready Yet', text: `Waiting for ${names} to be ready.` }, () => this.select('go'));
      return;
    }
    play('select');
    this.starting = true;
    this.net.start();
    this.#showGo();
  }

  /** The server turned Start Race down (online.js): it can be pressed again. */
  startFailed() {
    this.starting = false;
    if (this.room) this.#showGo();
  }
}

/** The page's address (the live site's in the app) with ?room=CODE: opening it goes straight to
 * joining this room. */
export function joinLink(code) {
  const url = new URL(siteUrl());
  url.search = `?room=${code}`;
  url.hash = '';
  return url.href;
}

/** Copies text to the clipboard; true when it worked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // no clipboard access (a plain http address): the old way
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position: fixed; left: -9999px; top: 0';
    document.body.append(area);
    area.select();
    let done = false;
    try {
      done = document.execCommand('copy');
    } catch { /* not allowed */ }
    area.remove();
    return done;
  }
}
