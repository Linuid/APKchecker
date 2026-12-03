// Start-up: loading screen while the title scene loads, then the home screen.
import { TitleBackground } from './background.js';
import { AudioScreen } from './audio-settings.js';
import { CarSelectScreen } from './car-select.js';
import { CarView } from './car-view.js';
import { DeviceControlsScreen } from './control-help.js';
import { ControlsScreen } from './controls-screen.js';
import { CreditsScreen } from './credits.js';
import * as gfx from './graphics.js';
import { AdvancedGraphicsScreen } from './graphics-advanced.js';
import { GraphicsScreen } from './graphics-screen.js';
import { HomeScreen } from './home.js';
import { MainMenuScreen } from './main-menu.js';
import { Online } from './online/online.js';
import { PauseScreen } from './pause.js';
import { PodiumScreen } from './podium.js';
import { StageSelectScreen, TrackSelectScreen } from './quick-race.js';
import { Race } from './race/race.js';
import { RaceHud } from './race/race-hud.js';
import { ResultsScreen } from './results.js';
import { MessageBox } from './message-box.js';
import { SafeZoneScreen } from './safe-zone.js';
import { SettingsScreen } from './settings.js';
import { loadSounds, play, soundLocked, startMusic, unlock } from './sound.js';
import { MenuInput } from './input.js';
import { LoadingScreen } from './loading.js';
import { OfflineFiles } from './offline.js';
import { Presence } from './net/presence.js';
import { windowsApp } from './net/server-url.js';
import { touchFirst } from './device.js';
import { gpuInfo } from './windows-app.js';

const $ = (selector) => document.querySelector(selector);
const loading = new LoadingScreen($('#loading'));

if (location.protocol === 'file:') {
  // Browsers block loading the 3D files from a double-clicked page; start.bat serves them.
  loading.message('Open the game with start.bat');
} else {
  start();
}

function toast(text) {
  const el = $('#toast');
  el.hidden = true;
  el.textContent = text;
  void el.offsetWidth;          // restart the animation
  el.hidden = false;
}

async function start() {
  startMusic();                 // the game starts its menu song as it opens
  const presence = new Presence().start();       // the players-online badges (hidden until the server answers)
  // the game kept on the device (sw.js): the first start downloads what the menus and races need
  const offline = await OfflineFiles.start();
  const core = await offline.missing(['core', 'lib']);
  let downloaded = 0;
  if (core.length) {
    loading.label('Downloading the game');
    await offline.download(core, (done, total) => { loading.progress = 0.7 * (done / total); });
    loading.label('Loading');
    downloaded = 0.7;
  }
  const input = new MenuInput();
  const background = new TitleBackground($('#scene'));
  const messageBox = new MessageBox($('#message-box'));
  const home = new HomeScreen($('#home'), input, messageBox);
  const settings = new SettingsScreen($('#settings'), input, messageBox);
  const audio = new AudioScreen($('#audio'), input);
  const graphics = new GraphicsScreen($('#graphics'), input, messageBox, toast);
  const advanced = new AdvancedGraphicsScreen($('#graphics-advanced'), input, messageBox);
  const safeZone = new SafeZoneScreen($('#safe-zone'), input);
  const controls = new ControlsScreen($('#controls'), input, messageBox);
  const gamepadHelp = new DeviceControlsScreen($('#controls-gamepad'), input, {
    boxes: [{ name: 'cameraTilt', key: 'cameraTilt' }, { name: 'autoAccelerate', key: 'autoThrottleGamePad' }],
    first: 'autoAccelerate',
    autoThrottle: 'autoThrottleGamePad',
  });
  const keyboardHelp = new DeviceControlsScreen($('#controls-keyboard'), input, {
    boxes: [{ name: 'autoAccelerate', key: 'autoThrottleKeyboard' }],
    first: 'autoAccelerate',
    autoThrottle: 'autoThrottleKeyboard',
  });
  const credits = new CreditsScreen($('#credits'), input, background);
  const mainMenu = new MainMenuScreen($('#main-menu'), input, background, messageBox);
  // the game's screen stack: Title > Main Menu (Play) > Engine Class (Quick Race) > Track > Car, or
  // Title > Settings > Audio, Controls, Graphics or Credits > Gamepad or Keyboard, Advanced
  // Settings or Safe Zone
  home.onPlay = (titleGone) => mainMenu.enter(titleGone);
  mainMenu.onBack = () => home.comeBack('play');
  home.onSettings = () => settings.enter();
  settings.onBack = () => home.comeBack();
  settings.onAudio = () => audio.enter();
  settings.onGraphics = () => graphics.enter();
  settings.onControls = () => controls.enter();
  settings.onCredits = () => credits.enter();
  credits.onBack = () => settings.enter();
  controls.onBack = () => settings.enter();
  controls.onGamepad = () => gamepadHelp.enter();
  controls.onKeyboard = () => keyboardHelp.enter();
  gamepadHelp.onBack = () => controls.enter();
  keyboardHelp.onBack = () => controls.enter();
  audio.onBack = () => settings.enter();
  graphics.onBack = () => settings.enter();
  graphics.onAdvanced = () => advanced.enter();
  graphics.onSafeZone = () => safeZone.enter();
  advanced.onBack = () => graphics.enter();
  safeZone.onBack = () => graphics.enter();
  const screens = [home, mainMenu, settings, audio, graphics, advanced, safeZone, controls, gamepadHelp, keyboardHelp, credits];
  // the Quick Race screens, once their lists (engine classes and tracks; cars, drivers and
  // paints) have loaded: Engine Class > Track > Car, Driver and Paint > the race > the results
  let carView = null;
  let race = null;                // the race being run, which then gets the screen
  let online = null;              // the online screens (online/online.js), once the lists are in
  let pauseMenu = null;           // the race's pause menu (pause.js), once the lists are in
  let fromPauseMenu = null;       // { screen, onBack }: Audio or Controls, opened from it
  const raceHud = new RaceHud($('#race-hud'));
  const results = new ResultsScreen($('#results'), input);
  screens.push(results);
  // the online Championships' cups (ui/cups.json; without it online rooms run single races only)
  const cupsData = fetch('assets/ui/cups.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const quickRace = Promise.all(['quick_race', 'garage'].map((name) => fetch(`assets/ui/${name}.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${name}.json: ${r.status}`))))).concat(cupsData))
    .then(([data, garage, cups]) => {
      const stageSelect = new StageSelectScreen($('#quick-race-stage'), input, background, messageBox, data);
      const trackSelect = new TrackSelectScreen($('#quick-race-track'), input, background, messageBox, data);
      carView = new CarView($('#car-select .car-panel__view'), garage);
      carView.setDisplayScale(gfx.get('displayScale'));
      const carSelect = new CarSelectScreen($('#car-select'), input, background, garage, carView);
      mainMenu.onQuickRace = () => stageSelect.enter();
      stageSelect.onBack = () => mainMenu.enter();
      stageSelect.onStage = () => trackSelect.enter();
      trackSelect.onBack = () => stageSelect.enter();
      trackSelect.onTrack = (track) => carSelect.enter(track);
      carSelect.onBack = () => trackSelect.enter();
      carSelect.onReady = (choice) => startRace(choice);
      // Online Multiplayer: the player's name > the lobby > Choose Car (the car select in its
      // online mode) > the lobby > the race > the results > the lobby
      online = new Online({ input, background, messageBox, toast, garage, tracks: data.tracks, cups, carSelect });
      mainMenu.onOnline = () => online.enter();
      mainMenu.onLan = () => online.enterLan();               // the same screens, for a game on the Wi-Fi
      online.onBack = () => mainMenu.enter();
      online.onRace = (net, info) => startOnlineRace(net, info);
      online.onLost = () => stopOnlineRace();
      screens.push(stageSelect, trackSelect, carSelect, ...online.screens);
      // the race's pause menu (the game's Screens/Pause): Start or Esc in a race. Resume goes back
      // to the race; Restart runs it again from the loading screen; Quit Event goes back to the
      // tracks (online: Leave Match, out of the room); Audio and Controls come back to it.
      pauseMenu = new PauseScreen($('#pause'), input, online.confirm);
      screens.push(pauseMenu);
      pauseMenu.onResume = () => {
        race?.pause(false);
        race?.menu(false);
      };
      pauseMenu.onRestart = async () => {
        const choice = race?.choice;
        race?.dispose();
        race = null;
        await startRace(choice);
      };
      pauseMenu.onQuit = async () => {
        if (race?.net) {
          stopOnlineRace();
          online.leaveRace();
          return;
        }
        loading.show();
        race?.dispose();
        race = null;
        background.moveCamera('quickRace', 0);
        trackSelect.enter();
        await loading.finish(600);
      };
      /** A settings screen from the pause menu: its Back comes back to the menu (and after that
       * to Settings again, as before). */
      const fromPause = (screen, name) => {
        fromPauseMenu = { screen, onBack: screen.onBack };
        screen.onBack = () => {
          screen.onBack = fromPauseMenu.onBack;
          fromPauseMenu = null;
          pauseMenu.comeBack(name);
        };
        screen.enter();
      };
      pauseMenu.onAudio = () => fromPause(audio, 'audio');
      pauseMenu.onControls = () => fromPause(controls, 'controls');
      // the championship podium after an online cup (podium.js, the game's SplitScreen_Podium):
      // await bbr.podium.show({ title, rows }) until the player leaves it; bbr.podium.hide()
      const podium = new PodiumScreen($('#podium'), input, background, garage, screens);
      screens.push(podium);
      window.bbr = Object.assign(window.bbr ?? {}, { stageSelect, trackSelect, carSelect, carView, results, raceHud, online, pauseMenu, podium });

      /** The game's StartActionGame: the loading screen while the track and cars load, then the
       * race gets the screen. After the results, back to the tracks the same way. */
      async function startRace(choice) {
        loading.show();
        carSelect.hide();
        const next = new Race(background.renderer, garage, raceHud);
        try {
          await next.load(choice, background.skyCube, (p) => { loading.progress = p; });
        } catch (error) {
          console.error(error);
          toast(`${choice.track.name} could not load`);
          trackSelect.enter();
          await loading.finish(0);
          return;
        }
        next.setWater(background.waterOptions);
        race = next;
        window.bbr.race = race;
        next.onFinish = (outcome) => results.show(outcome);
        await loading.finish(2000);               // the game's MinimumLoadingScreenTime
        next.start();
      }

      /** An online race (online.js calls it when the host starts the room's race), run like a
       * quick race: the loading screen while the track and the cars load, then the race. The race
       * is given the room's race as well ({ net, race: the server's race: track, laps, grid }):
       * this player's car comes from the grid, the others are the other players' and the AI
       * racers. Its outcome goes to the results' online mode; if it can't load, back to the lobby
       * to wait for the next one. */
      let onlineRun = 0;                          // this online race's number (stopOnlineRace ends it)
      async function startOnlineRace(net, info) {
        const run = ++onlineRun;
        loading.show();
        // a cup's next race: the one before (still on behind its standings) and its screens go
        closePause();
        online.cupResults.hide();
        results.hide();
        race?.dispose();
        race = null;
        const choice = online.choiceFor(info);
        const next = new Race(background.renderer, garage, raceHud);
        try {
          await next.load(choice, background.skyCube, (p) => { loading.progress = p; }, { net, race: info });
        } catch (error) {
          console.error(error);
          try { next.dispose(); } catch { /* half loaded */ }
          if (run !== onlineRun) return;
          toast(`${choice.track.name} could not load`);
          online.raceFailed();
          await loading.finish(0);
          return;
        }
        if (run !== onlineRun) {                  // gone meanwhile (the connection dropped)
          next.dispose();
          return;
        }
        next.setWater(background.waterOptions);
        race = next;
        window.bbr.race = race;
        next.onFinish = (outcome) => {
          if (run !== onlineRun) return;
          closePause();                           // the race is over: the menu goes if it was up
          const shown = online.outcome(outcome, info);
          if (shown.champ) online.cupResults.show(shown);   // a cup's: results with points, standings
          else results.show(shown);
        };
        // a cup's last race: the podium gets what it needs now, under the loading screen
        if (info.cup && info.cup.event >= info.cup.events) window.bbr.podium?.preload?.()?.catch(() => {});   // (show() says why)
        await loading.finish(600);
        if (run === onlineRun) next.start();
      }

      /** The online race ends early (the connection dropped): the race, its loading screen and
       * its results go (online.js then says so and goes back to the main menu). */
      function stopOnlineRace() {
        onlineRun++;
        closePause();
        race?.dispose();
        race = null;
        results.hide();
        online.cupResults.hide();
        window.bbr.podium?.hide?.();
        if (!$('#loading').hidden) loading.finish(0);
      }

      // a cup: Leave on its standings (after the game's question) goes out of the room; after its
      // last race, its podium (podium.js: the game goes from the last results to its
      // SplitScreen_Podium), then the room's lobby, open again
      online.cupResults.onLeave = () => {
        stopOnlineRace();
        online.leaveRace();
      };
      online.cupResults.onDone = async (shown) => {
        const run = onlineRun;
        online.cupResults.hide();
        race?.dispose();
        race = null;
        if (shown.champ?.final && window.bbr.podium) {
          try {
            await window.bbr.podium.show({ title: shown.champ.name, rows: shown.champ.standings });
          } catch (error) {
            console.error(error);
          }
          if (run !== onlineRun) return;          // the connection dropped meanwhile
        }
        loading.show();
        background.moveCamera('quickRace', 0);
        online.backToLobby();
        await loading.finish(600);
      };

      results.onDone = async (outcome) => {
        loading.show();
        race?.dispose();
        race = null;
        background.moveCamera('quickRace', 0);
        if (outcome?.online) online.backToLobby();
        else trackSelect.enter();
        await loading.finish(600);
      };
    }, (error) => console.warn(error));
  /** The pause menu over the race: a quick race stops where it is, an online one goes on. */
  function pauseRace() {
    if (!pauseMenu || !race?.canPause()) return;
    if (race.net) race.menu(true);
    else race.pause(true);
    play('select');
    pauseMenu.show({ online: Boolean(race.net), cup: online?.net?.room?.mode === 'cup', lanHost: Boolean(race.net && online?.hosting) });
  }

  /** The pause menu put away without a word (the race ended under it, or the connection went). */
  function closePause() {
    online?.confirm?.dismiss?.();
    if (pauseMenu?.active) pauseMenu.close();
    if (fromPauseMenu) {                            // Audio or Controls (or their help) from it
      fromPauseMenu.screen.onBack = fromPauseMenu.onBack;
      fromPauseMenu = null;
      for (const screen of [audio, controls, gamepadHelp, keyboardHelp]) if (screen.active) screen.close();
    }
    race?.menu(false);
  }

  /** Whether the race itself has the controls (no menu or box over it). */
  const racing = () => race && !race.paused && !race.inMenu && !messageBox.isOpen && !screens.some((screen) => screen.active);

  // commands go to the message box while it is up, else to the screen in front; in a race, Start
  // (and Back from anything but a gamepad, whose B is the brake: Esc on the keyboard, the Android
  // app's Back button, the touch HUD's pause button) opens the pause menu
  input.addEventListener('command', (e) => {
    unlock();
    let command = e.detail;
    if (race?.phase === 'intro') {                 // any button skips the race's intro
      race.skip();
      return;
    }
    if (racing() && (command === 'pause' || (command === 'back' && !e.fromPad))) {
      pauseRace();
      return;
    }
    if (command === 'pause' && !pauseMenu?.active) command = 'confirm';     // elsewhere Start presses as A does
    if (messageBox.isOpen) messageBox.command(command);
    else screens.find((screen) => screen.active)?.command(command);
  });
  // a quick race pauses when its tab is hidden (an online one races on)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && racing() && !race.net) pauseRace();
  });
  applyGraphics(background, carView);
  gfx.onChange(() => {
    applyGraphics(background, carView);
    race?.setWater(background.waterOptions);
  });
  addEventListener('pointerdown', () => { if (race?.phase === 'intro') race.skip(); });   // a click or tap too
  // a phone: no long-press menu on the game's pictures (the race's touch HUD stops its own)
  if (touchFirst) addEventListener('contextmenu', (e) => e.preventDefault());
  graphics.showGpu(background.gpuName());
  // the GPU choice: the Windows app's own (windows-app.js), or start.bat's game window's (server.js)
  if (windowsApp()) gpuInfo().then((info) => info && graphics.addGpuChoice(info, background.gpuName()));
  else gameWindowGpu().then((launcher) => launcher && graphics.addGpu(launcher, background.gpuName()));

  window.bbr = Object.assign(window.bbr ?? {}, { background, home, mainMenu, settings, audio, graphics, advanced, safeZone, controls, gamepadHelp, keyboardHelp, credits, input, gfx, presence });   // handy for poking at the game from the browser console
  input.addEventListener('padconnected', () => {
    toast(soundLocked() ? 'Controller connected. Click or press a key once for sound' : 'Controller connected');
  });
  input.addEventListener('paddisconnected', () => toast('Controller disconnected'));

  // V-Sync 60 Hz off (the game's flip interval 2): a new picture every other screen refresh.
  // A phone draws 60 pictures a second at most, as the game does there, though its screen may
  // refresh 90 or 120 times: evenly spaced pictures, and a phone that stays cooler (a hot one
  // slows itself down). A refresh counts once 1/60 s has passed since the last (4 ms early is near enough).
  let refreshes = 0;
  let nextRefresh = 0;
  const frame = (now) => {
    input.poll(now);
    let refresh = true;
    if (touchFirst) {
      refresh = now >= nextRefresh - 4;
      if (refresh) nextRefresh = Math.max(nextRefresh + 1000 / 60, now + 1000 / 60 - 4);
    }
    if (refresh && ++refreshes % gfx.get('flipInterval') === 0) (race ?? background).render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // progress: the font and menu art first (a small share), then the 3D scene
  let artDone = 0;
  let scene = 0;
  const update = () => { loading.progress = downloaded + (1 - downloaded) * (0.12 * artDone + 0.88 * scene); };
  const art = [...document.querySelectorAll('#home img')].map((img) => img.decode().catch(() => {}));
  await Promise.all([document.fonts.load('1em "BBR Title"'), loadSounds().catch((e) => console.warn(e)), quickRace, ...art]);
  artDone = 1;
  update();

  try {
    await background.load((p) => { scene = p; update(); });
    carView?.setSky(background.lights, background.skyCube);   // the car select's light and sky: the front end's
  } catch (error) {
    console.error(error);
    toast('The 3D scene could not load');
  }
  await preloadImages();          // every screen's pictures ready before the first one shows
  await loading.finish();
  // a join link (?room=CODE) opens Online Multiplayer with the code filled in
  const joinCode = new URLSearchParams(location.search).get('room');
  if (joinCode && online) online.enter(joinCode);
  else home.show();
  // then the tracks, in the background (a race on one not here yet downloads it while it loads)
  const status = $('#download-status');
  offline.downloadTracks((index, count, part) => {
    status.hidden = index >= count;
    status.textContent = `Downloading tracks ${Math.min(index + 1, count)} of ${count}: ${Math.round(part * 100)}%`;
    if (index >= count) toast('Every track is on this device now');
  }).catch((error) => console.warn(error));
  window.bbr.offline = offline;
}

/** Decodes every picture the page shows: the <img>s of every screen and the stylesheets'
 * backgrounds, so no screen draws before its art is there. */
async function preloadImages() {
  const urls = new Set();
  for (const sheet of document.styleSheets) {
    let rules = [];
    try { rules = [...sheet.cssRules]; } catch { continue; }
    const visit = (list) => {
      for (const rule of list) {
        if (rule.cssRules) visit(rule.cssRules);
        for (const m of (rule.cssText ?? '').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
          if (!m[1].startsWith('data:')) urls.add(new URL(m[1], sheet.href ?? location.href).href);
        }
      }
    };
    visit(rules);
  }
  const decode = (img) => img.decode().catch(() => {});
  await Promise.all([
    ...[...document.images].filter((img) => img.getAttribute('src')).map(decode),
    ...[...urls].filter((u) => /\.(png|webp|jpe?g|gif|svg)(\?|$)/i.test(u)).map((u) => {
      const img = new Image();
      img.src = u;
      return decode(img);
    }),
  ]);
}

/** The graphics settings that change what is already here: the scene and the menus' area. */
function applyGraphics(background, carView) {
  background.setDisplayScale(gfx.get('displayScale'));
  carView?.setDisplayScale(gfx.get('displayScale'));
  background.setLowTextures(gfx.get('lowTextureLod'));
  background.setWater({ reflection: gfx.get('waterReflection'), normalMap: gfx.get('waterNormalMap'), detail: gfx.get('waterDetail') });
  document.documentElement.style.setProperty('--safe', gfx.get('safeZone'));
  background.setSafeZone(gfx.get('safeZone'));
}

/** In the game's own window (opened by start.bat: server.js adds ?window=game) on a computer
 * with two graphics cards, the local server can reopen it on either: its { gpu, gpus }. */
async function gameWindowGpu() {
  if (new URLSearchParams(location.search).get('window') !== 'game') return null;
  try {
    const response = await fetch('/launcher');
    const launcher = response.ok ? await response.json() : null;
    return launcher?.gpus?.length > 1 ? launcher : null;
  } catch {
    return null;
  }
}
