// Online multiplayer, the menus' side: from the main menu's Online Multiplayer to the race and
// back again. It holds the connection to the game's server (the NetClient of net/client.js, loaded
// when first needed), made as the Online Multiplayer screen opens (its room list is live) and kept
// until the player goes back to the main menu, and takes the player from screen to screen:
//   Online Multiplayer (name; the public races; Quick Join, Create Room, Join with Code) > the lobby
//   > Choose Car (the car select in its online mode) > the lobby > the race (main.js: onRace) > the
//   results > the lobby (the room reopens as the results come; new racers may be waiting there)
// On the way it says what happens in the room (a racer joining or leaving, a new host) in the
// lobby's footer (elsewhere the page's notice) or the game's message box,
// and what went wrong in plain words. If the connection drops while browsing, the list says so and
// it comes back by itself; in a room or a race, a message box says so and the main menu follows
// (onLost first lets main.js put a race away).
// A room's host may run a Championship instead of a single race (the lobby's switch; the cup on
// the Choose Championship screen, cup-select.js): its races follow one another, each ending on
// the game's split screen results and standings (cup-results.js, which main.js shows), until the
// last one's podium and the lobby again.
// LAN Multiplayer (enterLan) is the same flow from the LAN Multiplayer screen (lan/lan-screen.js:
// the games heard on the Wi-Fi, Host Game, Join with Address), with the room on a player's own
// device: Host Game runs the room server here (lan/host.js) and joins it; joining connects to the
// host's. A LAN room is one host's game: leaving it lets go of the connection (the host's leaving
// ends the game, and the others hear so: "host left", back to their LAN screen).
import { loadChoices } from '../choices.js';
import { CupResultsScreen } from '../cup-results.js';
import { LanHost } from '../lan/host.js';
import { LanScreen } from '../lan/lan-screen.js';
import { games as lanGames, playerUrl, showAddress, stopLooking } from '../lan/lan.js';
import { play } from '../sound.js';
import { ConfirmBox } from './confirm-box.js';
import { CupSelectScreen } from './cup-select.js';
import { nameList } from './fit.js';
import { ScreenKeyboard } from './keyboard.js';
import { LobbyScreen } from './lobby-screen.js';
import { OnlineScreen } from './online-screen.js';
import { RoomBox } from './room-box.js';
import { cleanCode } from './text-field.js';

const TIMEOUT = 10000;              // ms to reach the server, and for it to answer
const NOTICE_AFTER = 3000;           // ms of a dropped connection before "Reconnecting..." shows
const RETRY = 5000;                 // ms before trying the server again while browsing
const LIST_WAIT = 3000;             // ms Quick Join waits for the room list if it has none yet
const LAN_LOOK_EVERY = 1000;        // ms between looks at the games the device has heard
const LAN_LOOKING = 3000;           // ms "Looking..." shows before "No games found yet"
const HOST_LEFT = 'host left';      // a LAN game's host ended it (its hub's close reason)
const LAN_SILENT = 8000;            // ms without a word from a LAN host (4 pings): its connection counts as dropped
// a LAN game's troubles, in plain words
const LAN_PROBLEMS = {
  host: () => ({ title: 'Can\'t Host', text: 'This device couldn\'t start a LAN game. Check that it is on Wi-Fi and try again.' }),
  connect: () => ({ title: 'Can\'t Connect', text: 'That game can\'t be reached. Check the address, and that you are on the same Wi-Fi as the host. Some Wi-Fis keep devices apart: a phone\'s hotspot works then.' }),
  'not-found': () => ({ title: 'No Game Found', text: 'There is no game open at that address right now.' }),
  closed: () => ({ title: 'Connection Lost', text: 'The connection to the host was lost. Try again.' }),
  timeout: () => ({ title: 'No Answer', text: 'The host didn\'t answer. Check that you are on the same Wi-Fi and try again.' }),
};
// the server's refusals, in plain words
const PROBLEMS = {
  'not-found': (code) => ({ title: 'No Race Found', text: `There is no race with the code ${code ?? 'you typed'}. Check the code and try again.` }),
  full: () => ({ title: 'Race Full', text: 'That race already has 10 racers.' }),
  started: () => ({ title: 'Race Started', text: 'That race has already started. Try again once it is back in its lobby.' }),
  'not-host': () => ({ title: 'Host Only', text: 'Only the host can do that.' }),
  'not-ready': () => ({ title: 'Not Ready Yet', text: 'Not everyone is ready yet.' }),
  'bad-name': () => ({ title: 'Your Name', text: 'Names are 1 to 16 characters long. Try another one.' }),
  kicked: (code, message) => ({ title: 'Removed from the Room', text: message ?? 'The host removed you from that room.' }),
  update: (code, message) => ({ title: 'Update Needed', text: message ?? 'A game in this room needs the update for its track.' }),
  timeout: () => ({ title: 'No Answer', text: 'The race server didn\'t answer. Check your connection and try again.' }),
  closed: () => ({ title: 'Connection Lost', text: 'The connection to the race server was lost. Try again.' }),
  connect: () => ({ title: 'Can\'t Connect', text: 'The race server can\'t be reached right now. Check your connection and try again.' }),
};

export class Online {
  /** garage: ui/garage.json; tracks: quick_race.json's; cups: ui/cups.json (null without it: single
   * races only); carSelect: the CarSelectScreen; toast(text): the page's notice. */
  constructor({ input, background, messageBox, toast, garage, tracks, cups = null, carSelect }) {
    const $ = (selector) => document.querySelector(selector);
    this.messageBox = messageBox;
    this.toast = toast;
    this.garage = garage;
    this.tracks = tracks;
    this.cups = cups?.cups?.length ? cups : null;
    this.carSelect = carSelect;
    this.keyboard = new ScreenKeyboard($('#osk'));
    this.roomBox = new RoomBox($('#room-box'), input, this.keyboard);
    this.confirm = new ConfirmBox($('#confirm-box'), input);
    const parts = { keyboard: this.keyboard, roomBox: this.roomBox, garage, tracks, cups: this.cups?.cups ?? [] };
    this.screen = new OnlineScreen($('#online'), input, background, messageBox, parts);
    this.lanScreen = new LanScreen($('#lan'), input, background, messageBox, parts);
    this.mode = 'online';           // 'online' or 'lan': which way in this player came
    this.front = this.screen;       // that way's first screen (Online Multiplayer or LAN Multiplayer)
    this.lanHost = new LanHost();   // this device's LAN game, while it hosts one
    this.lanAddress = null;         // the LAN game's address as the lobby shows it
    this.lobby = new LobbyScreen($('#lobby'), input, background, messageBox, this.confirm, parts);
    // Choose Championship, and a cup race's results and standings (main.js shows those)
    this.cupSelect = this.cups ? new CupSelectScreen($('#cup-select'), input, background, messageBox, this.cups) : null;
    this.cupResults = new CupResultsScreen($('#cup-results'), input, this.confirm, { tracks, strings: this.cups?.strings });
    this.cupResults.onNext = () => this.net?.next();
    this.cupResults.clock = () => this.net?.serverNow() ?? Date.now();
    this.cupResults.hosting = () => this.hosting;
    this.lobby.onChooseCup = (id) => this.#chooseCup(id);
    this.net = null;
    this.linking = null;            // the connection being made (a promise of the NetClient)
    this.handlers = null;
    this.room = null;               // the room this player is in, as last seen (null: not in one)
    this.inRace = false;
    this.browsing = false;          // the Online Multiplayer screen's list is wanted
    this.rooms = null;              // the list as it came this time (null: not yet)
    this.browseTry = 0;
    this.retry = 0;
    this.attempt = 0;               // each create or join's number (Back gives up on one)
    this.onBack = null;             // () => the main menu
    this.onRace = null;             // (net, race) => main.js runs the race
    this.onLost = null;             // () => main.js puts the race, if any, away
    this.screen.onBack = () => {
      this.#disconnect();
      this.onBack?.();
    };
    this.screen.onCreate = (name, room) => this.#enterRoom(name, { create: room });
    this.screen.onQuickJoin = (name) => this.#enterRoom(name, { quick: true });
    this.screen.onJoin = (name, code) => this.#enterRoom(name, { code });
    this.lanScreen.onBack = this.screen.onBack;
    this.lanScreen.onHost = (name) => this.#enterRoom(name, { host: true });
    this.lanScreen.onJoin = (name, game) => this.#enterRoom(name, { game });
    this.lanScreen.onJoinAddress = (name, target) => this.#enterRoom(name, { target });
    this.lanHost.onFail = () => this.#lost({ reason: 'host stopped' });
    this.lobby.onLeave = () => this.#leave();
    this.lobby.onChooseCar = () => this.#chooseCar();
  }

  /** The screens main.js sends commands to. */
  get screens() {
    return [this.screen, this.lanScreen, this.lobby, this.cupSelect, this.cupResults].filter(Boolean);
  }

  /** Whether this device hosts the LAN game it is in (leaving it ends that game for everyone). */
  get hosting() {
    return this.mode === 'lan' && this.lanHost.running;
  }

  /** Opens the Online Multiplayer screen, its list live; a join link's code comes filled in. */
  enter(code = null) {
    this.#setMode('online');
    this.#browse();                                        // (the list starts afresh: "Looking...")
    this.screen.enter(code ? cleanCode(code) : null);
  }

  /** Opens the LAN Multiplayer screen, its list of the games on the Wi-Fi live. */
  enterLan() {
    this.#setMode('lan');
    this.#browse();
    this.lanScreen.enter();
  }

  #setMode(mode) {
    if (mode !== this.mode) this.#disconnect();
    this.mode = mode;
    this.front = mode === 'lan' ? this.lanScreen : this.screen;
  }

  // ---- the connection ---------------------------------------------------------------------

  /** The connection, made now if there is none (saying hello as `name`): to the game's server, or
   * to a LAN game's (url). One to somewhere else is let go first. */
  #connection(name, url = null) {
    if (this.net && this.net.url !== url) this.#dropNet();
    if (this.net?.connected) return Promise.resolve(this.net);
    this.linking ??= (async () => {
      const { NetClient } = await import('../net/client.js');
      const net = new NetClient({ url, tracks: this.tracks.map((track) => track.id), silentAfter: url ? LAN_SILENT : 0 });
      this.net = net;
      try {
        await within(net.connect(name), TIMEOUT, 'connect');
      } catch (error) {
        if (this.net === net) this.net = null;
        try { net.close(); } catch { /* not open */ }
        throw error;
      }
      if (this.net !== net) {                    // given up meanwhile (Back)
        try { net.close(); } catch { /* closing */ }
        throw Object.assign(new Error('given up'), { code: 'closed' });
      }
      this.#listen(net);
      return net;
    })().finally(() => { this.linking = null; });
    return this.linking;
  }

  #listen(net) {
    this.handlers = {
      rooms: (rooms) => {
        if (!this.browsing || this.mode === 'lan') return;    // (a LAN game's own list: Join with Address's)
        this.rooms = Array.isArray(rooms) ? rooms : rooms?.rooms ?? [];
        this.screen.setRooms(this.rooms);
      },
      room: (message) => this.#roomChanged(roomOf(message)),
      race: (message) => this.#raceStarts(message?.grid ? message : message?.race),
      left: (message) => this.#left(typeof message === 'string' ? message : message?.id),
      kicked: (message) => this.#kicked(message),
      error: (message) => this.#refused(message?.code ? message : message?.error ?? message),
      close: (message) => this.#lost(message),
      reconnecting: () => this.#comingBack(true),
      resumed: () => this.#comingBack(false, true),
    };
    for (const [type, fn] of Object.entries(this.handlers)) net.on(type, fn);
  }

  /** The connection dropped in a room and the page is getting it back (net/client.js): a notice at
   * the top if that takes over NOTICE_AFTER (most drops are a blink: nothing shows), the race going
   * on under it; "Back online" once it is back, if the notice showed. */
  #comingBack(on, back = false) {
    const notice = document.getElementById('net-reconnecting');
    if (!notice) return;
    clearTimeout(this.noticeTimer);
    if (on) {
      this.noticeTimer = setTimeout(() => { notice.hidden = false; }, NOTICE_AFTER);
      return;
    }
    const was = !notice.hidden;
    notice.hidden = true;
    if (was && back) this.toast?.('Back online');
  }

  /** Lets go of the connection (and gives up on whatever was being done with it), and of this
   * device's LAN game if it hosts one. */
  #disconnect() {
    this.#comingBack(false);
    this.attempt++;
    this.#stopBrowsing();
    this.#dropNet();
    this.#stopHosting();
  }

  /** Lets go of the connection only. */
  #dropNet() {
    const net = this.net;
    this.net = null;
    this.room = null;
    this.inRace = false;
    if (!net) return;
    if (this.handlers) for (const [type, fn] of Object.entries(this.handlers)) net.off(type, fn);
    this.handlers = null;
    try {
      net.close();
    } catch { /* already closed */ }
  }

  /** This device's LAN game ends (its players hear "host left"). */
  #stopHosting() {
    if (this.lanHost.running || this.lanHost.starting) this.lanHost.stop();
  }

  // ---- the room list ------------------------------------------------------------------------

  /** The public races, live while the Online Multiplayer screen is up; while the server can't
   * be reached, the list says so and it tries again every few seconds. */
  async #browse() {
    if (this.mode === 'lan') return this.#browseLan();
    clearTimeout(this.retry);
    this.browsing = true;
    this.rooms = null;                                     // (until this time's list comes)
    const attempt = ++this.browseTry;
    this.screen.setRooms(null, 'Looking for races...');     // (not the list from before: a new one comes)
    try {
      const net = await this.#connection(this.screen.name.value.trim());
      if (attempt !== this.browseTry || !this.browsing) return;
      net.watchRooms?.(true);                              // (the server sends the list at once: 'rooms')
    } catch {
      if (attempt !== this.browseTry || !this.browsing) return;
      this.screen.setRooms(null, 'The race server can\'t be reached right now. Trying again...');
      this.retry = setTimeout(() => this.#browse(), RETRY);
    }
  }

  /** The games on the LAN, live while the LAN Multiplayer screen is up: what the device has heard,
   * looked at every second. */
  #browseLan() {
    clearTimeout(this.retry);
    this.browsing = true;
    this.rooms = null;
    const attempt = ++this.browseTry;
    const since = Date.now();
    this.front.setRooms(null, 'Looking for games on your Wi-Fi...');
    const look = async () => {
      let why = null;
      let games = [];
      try {
        games = await lanGames();
      } catch (error) {
        console.warn('lan:', error);
        why = 'This device can\'t look for LAN games right now. Trying again...';
      }
      if (attempt !== this.browseTry || !this.browsing) return;
      this.rooms = games;
      if (games.length) this.front.setRooms(games);
      else this.front.setRooms(null, why ?? (Date.now() - since < LAN_LOOKING ? 'Looking for games on your Wi-Fi...'
        : 'No games found yet. Is the host on the same Wi-Fi?'));
      this.retry = setTimeout(look, LAN_LOOK_EVERY);
    };
    look();
  }

  #stopBrowsing() {
    const lan = this.browsing && this.mode === 'lan';
    this.browsing = false;
    this.browseTry++;
    clearTimeout(this.retry);
    if (lan) stopLooking().catch(() => {});
    if (this.net?.connected) this.net.watchRooms?.(false);
  }

  /** The list as it is now (for Quick Join); waits a moment for this visit's first one if it
   * hasn't come yet. fresh: the server's list in any case (a LAN game's: its host's rooms). */
  #roomsNow(net, fresh = false) {
    if (this.rooms && !fresh) return Promise.resolve(this.rooms);
    return new Promise((resolve) => {
      const stop = net.on('rooms', (rooms) => {
        stop?.();
        clearTimeout(timer);
        resolve(Array.isArray(rooms) ? rooms : []);
      });
      const timer = setTimeout(() => {
        stop?.();
        resolve([]);
      }, LIST_WAIT);
      net.watchRooms?.(true);
    });
  }

  // ---- into a room ----------------------------------------------------------------------------

  /** Creates a room ({ create: { name, public } }), joins one ({ code }) or Quick Joins
   * ({ quick }), as `name`, then the lobby. On a LAN: hosts a game ({ host }), joins one heard on
   * the LAN ({ game }) or the game at a typed address ({ target: { address, port } }). */
  async #enterRoom(name, { create = null, code = null, quick = false, host = false, game = null, target = null }) {
    const attempt = ++this.attempt;
    const lan = this.mode === 'lan';
    let reached = false;                                   // past the connection, at the room
    this.front.setPending(host ? 'Starting your game...' : this.net?.connected ? 'Just a moment...' : 'Connecting...');
    try {
      let url = null;
      if (host) {
        const hosted = await this.lanHost.start();
        if (attempt !== this.attempt) return;
        url = hosted.url;
        this.lanAddress = showAddress(hosted.addresses[0] ?? '127.0.0.1', hosted.port);
      } else if (game || target) {
        const { address, port } = game ?? target;
        url = playerUrl(address, port);
        this.lanAddress = showAddress(address, port);
      }
      const net = await this.#connection(name, url);
      if (attempt !== this.attempt) return;
      reached = true;
      const wish = this.#wish();
      let made = Boolean(create) || host;
      let room;
      if (quick) {
        ({ room, made } = await this.#quickJoin(net, name, wish, attempt));
      } else if (create || host) {
        this.front.setPending(host ? 'Opening your game...' : 'Creating your race...');
        room = await within(net.create(name, wish, create ?? { name: `${name}'s Race`.slice(0, 24), public: true }), TIMEOUT, 'timeout');
      } else if (target) {
        this.front.setPending('Joining the game...');
        const open = (await this.#roomsNow(net, true)).find((r) => r.open);
        if (!open) throw Object.assign(new Error('no game there'), { code: 'not-found' });
        room = await within(net.join(open.code, name, wish), TIMEOUT, 'timeout');
      } else {
        const joining = game?.code ?? code;
        this.front.setPending(game ? `Joining ${game.name}...` : `Joining race ${code}...`);
        room = await within(net.join(joining, name, wish), TIMEOUT, 'timeout');
      }
      if (attempt !== this.attempt) return;
      this.browsing = false;                               // (the server stopped the list)
      if (lan) stopLooking().catch(() => {});              // (in a game: the device stops listening for others)
      this.room = net.room ?? roomOf(room);                // (the latest, should more have come)
      this.front.setPending(null);
      await this.front.close();
      if (attempt !== this.attempt || !this.net || !this.room) return;
      this.lobby.setLan(lan ? { hosting: host, address: this.lanAddress } : null);
      this.lobby.enter(net, 'car');
      this.#welcome(made);
    } catch (error) {
      if (attempt !== this.attempt) return;
      if (!PROBLEMS[error?.code]) console.warn('online:', error);     // (a refusal is no fault)
      if (lan) {                                           // a LAN game half made or joined: let go
        this.#dropNet();
        this.#stopHosting();
      }
      this.front.setPending(null);
      play('alert');
      const message = lan ? lanProblem(error, reached) : reached || error?.code === 'timeout' ? problem(error, code) : PROBLEMS.connect();
      this.messageBox.open(message, () => this.front.refocus());
      if (!lan && !this.net?.connected) this.#browse();    // the list tries again by itself
    }
  }

  /** Quick Join: the open race with the most racers (the newest of those), the next if it has just
   * filled or started; with none open, a new public race named after the player. */
  async #quickJoin(net, name, wish, attempt) {
    const rooms = await this.#roomsNow(net);
    const open = rooms.filter((r) => r.open).sort((a, b) => b.players - a.players || (b.created ?? 0) - (a.created ?? 0));
    for (const r of open) {
      if (attempt !== this.attempt) break;
      this.screen.setPending(`Joining ${r.name}...`);
      try {
        return { room: await within(net.join(r.code, name, wish), TIMEOUT, 'timeout'), made: false };
      } catch (error) {
        if (!['full', 'started', 'not-found'].includes(error?.code)) throw error;
      }
    }
    this.screen.setPending('Creating your race...');
    const room = await within(net.create(name, wish, { name: `${name}'s Race`.slice(0, 24), public: true }), TIMEOUT, 'timeout');
    return { room, made: true };
  }

  /** The car, driver and paint this player last picked (the car select's), to start with. */
  #wish() {
    const saved = loadChoices();
    const car = this.garage.cars.find((c) => c.id === saved.car) ?? this.garage.cars[0];
    const driver = this.garage.drivers.find((d) => d.id === saved.driver) ?? this.garage.drivers[0];
    const paint = [car.paint, ...this.garage.paints].find((p) => p.id === saved.paints?.[car.id]) ?? car.paint;
    return { car: car.id, driver: driver.id, paint: paint.id };
  }

  /** In the lobby at last: a new room gets the host's last track, and Single Race or the cup
   * the host last ran. (Any driver may be taken by several players, so the one wished for is
   * always the one given.) */
  #welcome(made) {
    const saved = loadChoices();
    if (made && saved.track && saved.track !== this.room?.track && this.tracks.some((t) => t.id === saved.track)) this.net.setTrack(saved.track);
    if (made && this.cups && saved.onlineMode === 'cup') {
      const cup = this.cups.cups.find((c) => c.id === saved.onlineCup) ?? this.cups.cups[0];
      this.net.setMode('cup', cup.id);
    }
  }

  /** The host's Choose Championship (from the cup's card in the lobby): back to the lobby with the
   * cup picked (or as it was, on Back). */
  #chooseCup(id) {
    if (!this.cupSelect || !this.net || !this.room) return;
    const still = () => this.net && this.room && !this.inRace;
    this.cupSelect.onChoose = (cup) => {
      if (!still()) return;
      this.lobby.enter(this.net, 'track');
      this.lobby.pickCup(cup);
    };
    this.cupSelect.onBack = () => {
      if (still()) this.lobby.enter(this.net, 'track');
    };
    this.cupSelect.enter(id);
  }

  // ---- in the room ----------------------------------------------------------------------------

  #me() {
    return this.room?.players.find((p) => p.id === this.net?.id) ?? null;
  }

  /** The room changed. (A room from before this player left it, still on its way, is let be.) */
  #roomChanged(room) {
    if (!room || !this.room || room.code !== this.room.code) return;
    const before = this.room;
    this.room = room;
    if (!this.inRace) this.#news(before, room);
    this.lobby.update(room);                       // hidden or not: it opens up to date
    // a cup's standings: who the next race still waits for (besides this player)
    const waiting = room.champ?.waiting ?? [];
    this.cupResults.setWaiting(room.players.filter((p) => waiting.includes(p.id) && p.id !== this.net?.id).map((p) => p.name));
  }

  /** Who came and went, and a new host, in one notice. */
  #news(before, room) {
    const joined = room.players.filter((p) => !before.players.some((q) => q.id === p.id));
    const left = before.players.filter((p) => !room.players.some((q) => q.id === p.id));
    const news = [];
    if (joined.length) news.push(`${nameList(joined.map((p) => p.name))} joined`);
    if (left.length) news.push(`${nameList(left.map((p) => p.name))} left`);
    if (room.host !== before.host) {
      news.push(room.host === this.net?.id ? 'You are the host now'
        : `${room.players.find((p) => p.id === room.host)?.name ?? 'Someone else'} is the host now`);
    }
    if (news.length) this.#notify(`${news.join('. ')}.`);
  }

  /** News for the player: in the lobby's footer while the lobby is up (the page's notice would
   * cover the room's name), else the page's notice. */
  #notify(text) {
    if (this.lobby.active) this.lobby.notice(text);
    else this.toast(text);
  }

  /** A player left: in the lobby, their row goes (the room's next state will agree). */
  #left(id) {
    if (!this.room || this.inRace || !id) return;
    this.#roomChanged({ ...this.room, players: this.room.players.filter((p) => p.id !== id) });
  }

  /** The server turned something down. */
  #refused(error) {
    this.lobby.startFailed();
    if (this.inRace) {
      console.warn('online:', error);
      return;
    }
    play('alert');
    this.messageBox.open(problem(error), () => {
      if (this.lobby.active) this.lobby.select(this.lobby.focused);
    });
  }

  /** Choose Car: the car select in its online mode (any driver, even one another player races
   * as). Choosing isn't being ready, so a ready player stops being ready. */
  #chooseCar() {
    const me = this.#me();
    if (!me || !this.net || this.inRace) return;
    if (me.ready) this.net.ready(false);
    // (the race may start, or the connection drop, while the car select is on its way out)
    const still = () => this.net && this.room && !this.inRace;
    this.carSelect.enter(null, {
      choice: me.choice,
      onChoose: (choice) => {
        if (!still()) return;
        this.net.choose(choice);
        this.lobby.enter(this.net, 'go');
      },
      onBack: () => {
        if (still()) this.lobby.enter(this.net, 'car');
      },
    });
  }

  /** Out of the room, the connection kept: back to Online Multiplayer and its list. (A LAN game is
   * one host's: out of it, the connection goes too, and a host's leaving ends the game.) */
  #outOfRoom() {
    try {
      this.net?.leave();
    } catch { /* gone already */ }
    this.room = null;
    this.inRace = false;
    this.#lanLetGo();
    this.#browse();
    this.front.enter();
  }

  /** On a LAN, out of the game: its connection goes, and this device's game if it hosted it. */
  #lanLetGo() {
    if (this.mode !== 'lan') return;
    this.#dropNet();
    this.#stopHosting();
  }

  /** The host took this player out of the room: back to Online Multiplayer and its list, and a
   * message box says who did it. */
  #kicked(message) {
    if (!this.room) return;
    this.confirm.dismiss();
    this.roomBox.dismiss();
    this.lobby.hide();
    this.cupSelect?.hide();
    if (this.carSelect.online) this.carSelect.hide();
    this.room = null;
    this.inRace = false;
    this.#lanLetGo();
    this.#browse();
    this.front.enter();
    play('alert');
    const room = message?.room ? `"${message.room}"` : 'the room';
    this.messageBox.open({ title: 'Removed from the Room', text: `${message?.by ?? 'The host'} removed you from ${room}.` },
      () => this.front.refocus());
  }

  /** Leave (after the lobby's "Leave the Room?"). */
  #leave() {
    if (this.inRace) this.onLost?.();         // the race started as the lobby went: put it away
    this.#outOfRoom();
  }

  /** Leave Match, from the race's pause menu (main.js has put the race away first): out of the
   * room, back to Online Multiplayer with its live list, without a word of any trouble. */
  leaveRace() {
    this.confirm.dismiss();
    this.roomBox.dismiss();
    this.lobby.hide();
    this.cupSelect?.hide();
    if (this.carSelect.online) this.carSelect.hide();
    this.#outOfRoom();
  }

  /** The connection dropped (message: the close's { code, reason }). Browsing: the list says so and
   * tries again. In a room or a race: a message box says so, then the main menu (on a LAN: the LAN
   * screen, saying whether the host ended the game or the connection to it was lost). */
  #lost(message = {}) {
    if (!this.net) return;
    const inRoom = Boolean(this.room) || this.inRace;
    const waiting = this.front.pending;
    const lan = this.mode === 'lan';
    const hosted = this.hosting;
    this.#disconnect();
    if (!inRoom) {
      if (!this.front.active) return;
      this.front.setPending(null);
      this.#browse();                                       // (it shows "Looking..." and tries again)
      if (waiting) {
        play('alert');
        this.messageBox.open((lan ? LAN_PROBLEMS : PROBLEMS).closed(), () => this.front.refocus());
      }
      return;
    }
    this.onLost?.();
    this.confirm.dismiss();
    this.roomBox.dismiss();
    this.front.hide();
    this.lobby.hide();
    this.cupSelect?.hide();
    this.cupResults.hide();
    if (this.carSelect.online) this.carSelect.hide();
    play('alert');
    const why = !lan ? { title: 'Connection Lost', text: 'The connection to the race server was lost.' }
      : hosted ? { title: 'Game Stopped', text: 'Your LAN game stopped. You can host it again from LAN Multiplayer.' }
      : message?.reason === HOST_LEFT ? { title: 'Game Ended', text: 'The host ended the game.' }
      : { title: 'Connection Lost', text: 'The connection to the host was lost.' };
    this.messageBox.open(why, () => (lan ? this.enterLan() : this.onBack?.()));
  }

  // ---- the race -------------------------------------------------------------------------------

  /** The host started the race: the screens go and main.js runs it. */
  #raceStarts(race) {
    if (!race || !this.room) return;
    this.inRace = true;
    this.confirm.dismiss();
    this.roomBox.dismiss();
    if (this.keyboard.isOpen) this.keyboard.close('back');
    if (this.messageBox.isOpen) this.messageBox.close();
    this.front.hide();
    this.lobby.hide();
    this.cupSelect?.hide();
    if (this.carSelect.online) this.carSelect.hide();
    this.onRace?.(this.net, race);
  }

  /** This player's part of the race, as Race.load takes it: the quick_race.json track and the car,
   * driver and paint (garage.json entries) of this player's car on the grid. */
  choiceFor(race) {
    const entry = race.grid.find((car) => car.id === this.net?.id) ?? race.grid.find((car) => !car.ai) ?? race.grid[0];
    const car = this.garage.cars.find((c) => c.id === entry?.choice?.car) ?? this.garage.cars[0];
    const driver = this.garage.drivers.find((d) => d.id === entry?.choice?.driver) ?? this.garage.drivers[0];
    const paints = [car.paint, ...this.garage.paints, ...this.garage.drivers.map((d) => d.aiPaint).filter(Boolean)];
    const paint = paints.find((p) => p.id === entry?.choice?.paint) ?? car.paint;
    const track = this.tracks.find((t) => t.id === race.track) ?? this.tracks[0];
    return { track, car, driver, paint };
  }

  /** The race's outcome as the results show it: { online, rows: [{ name, driver, car, time,
   * player, dnf, ai }], winner }, with each row's car and driver as garage.json entries. A plain
   * quick race's outcome (the stand-in until the online race is in) is named from the grid. */
  outcome(outcome, race) {
    const car = (c) => (typeof c === 'string' ? this.garage.cars.find((x) => x.id === c) : c);
    const driver = (d) => (typeof d === 'string' ? this.garage.drivers.find((x) => x.id === d) : d);
    let rows;
    if (outcome.online) {
      rows = outcome.rows.map((row) => {
        // a car the race couldn't name (its player gone): its car and driver from the grid
        const entry = race?.grid.find((g) => g.name === row.name && Boolean(g.ai) === Boolean(row.ai));
        return {
          ...row,
          car: car(row.car ?? entry?.choice?.car) ?? this.garage.cars[0],
          driver: driver(row.driver ?? entry?.choice?.driver) ?? this.garage.drivers[0],
        };
      });
    } else {
      const me = this.#me();
      rows = outcome.rows.map((row) => {
        const entry = race?.grid.find((g) => g.choice?.driver === row.driver.id && g.id !== this.net?.id);
        const person = row.player || (entry && !entry.ai);
        return {
          name: row.player ? me?.name ?? 'You' : person ? entry.name : row.driver.name,
          driver: row.driver, car: row.car, time: row.time, player: row.player, dnf: false, ai: !person,
        };
      });
    }
    let winner = outcome.winner ?? rows[0];
    if (typeof winner === 'string') winner = rows.find((row) => row.name === winner) ?? { name: winner };
    // a cup's race: each car's points (the server's, in the same order), and the cup's standings
    // with their cars, drivers and paints as garage.json entries (cup-results.js, the podium)
    const champ = outcome.online ? this.net?.race?.champ : null;
    if (!champ) return { ...outcome, online: true, rows, winner };
    const server = this.net.race.results ?? [];
    rows = rows.map((row, i) => ({ ...row, points: server[i]?.points ?? 0, dnf: Boolean(server[i]?.dnf) }));
    const standings = champ.standings.map((s) => ({ ...s, ...this.#entries(s.choice), player: s.id === this.net.id }));
    return { ...outcome, online: true, rows, winner, champ: { ...champ, standings } };
  }

  /** A { car, driver, paint } choice of ids as garage.json entries (an AI racer's paint is its driver's). */
  #entries(choice) {
    const car = this.garage.cars.find((c) => c.id === choice?.car) ?? this.garage.cars[0];
    const driver = this.garage.drivers.find((d) => d.id === choice?.driver) ?? this.garage.drivers[0];
    const paints = [car.paint, ...this.garage.paints, ...this.garage.drivers.map((d) => d.aiPaint).filter(Boolean)];
    return { car, driver, paint: paints.find((p) => p.id === choice?.paint) ?? car.paint };
  }

  /** After the results (Continue): the lobby (the room reopened there as the results came; the
   * server takes `back` either way). */
  backToLobby() {
    this.inRace = false;
    if (!this.net || !this.room) return;
    this.net.back();
    this.lobby.enter(this.net, 'go');
  }

  /** The race couldn't load: back to the lobby, to wait there for the next one. */
  raceFailed() {
    this.inRace = false;
    if (this.net && this.room) this.lobby.enter(this.net, 'go');
  }
}

/** The room state, from a 'room' message or the state itself. */
function roomOf(message) {
  return message?.players ? message : message?.room ?? null;
}

/** A promise that gives up after `ms` (an Error with .code `code`). */
function within(promise, ms, code) {
  let timer;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`no answer in ${ms} ms`), { code })), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** What went wrong with a LAN game, for the message box: this device couldn't host, the game
 * couldn't be reached (reached: false), or what its host said. */
function lanProblem(error, reached) {
  if (error?.code === 'host') return LAN_PROBLEMS.host();
  if (!reached) return LAN_PROBLEMS.connect();
  return LAN_PROBLEMS[error?.code]?.() ?? problem(error);
}

/** What went wrong, for the message box. */
function problem(error, code) {
  const known = PROBLEMS[error?.code];
  if (known) return known(code, error?.message);
  return { title: 'Something Went Wrong', text: error?.message ? `The race server said: ${error.message}` : 'Try again in a moment.' };
}
