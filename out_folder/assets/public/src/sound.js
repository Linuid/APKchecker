// The game's sounds, played with Howler.js (index.html loads it as a plain script).
// - Menu sounds, recorded from the game's own sound bank by 9_web_assets.py: UI/Navigate when the
//   selection moves, UI/Select when a button is pressed, UI/Back for Back and UI/Alert for a
//   button that can't be used now; UI/Play and UI/StartRace when the car select is ready to go.
// - Menu song: like the game (ConstantDB FrontEndMusic "hawaiian_beach"), it starts as the game
//   opens, during the loading screen, and loops. The game doesn't fade it in.
// - The credits' fireworks (Environment/Firework, as heard from the credits camera). The game's
//   sound varies each time, so there are a few takes of it and each firework plays one at random.
// All of them are Opus files (a fraction of the size, the same sound), with the original WAV and
// MP3 for browsers that can't play Opus.
// A browser tab only lets a page make sound once the player has clicked or pressed a key (a
// controller doesn't count), so there sound starts from then on. The game's own window (see
// server.js) allows sound straight away.
const { Howl, Howler } = window;

// The player's volumes (the Audio screen), 0 to 1 like the game's settings. The game's
// defaults are 0.8; this browser keeps the player's own.
export const DEFAULT_VOLUME = 0.8;
const SAVED = 'bbr.volume';
const volumes = loadVolumes();
// The game plays the menu song at -6 dB (times the music volume). This recording is mastered
// 3.1 dB louder than the game's own copy, so it comes down by that too.
const SONG_LEVEL = 10 ** ((-6 - 3.1) / 20);

Howler.autoSuspend = false;       // Howler would stop the audio after 30 s without a sound

const effects = {};
// The song streams, like the game's music, and its audio element repeats it by itself (rather
// than Howler restarting it when it reckons the song has ended).
const music = new Howl({
  src: ['assets/music/hawaiian_beach.opus', 'assets/music/hawaiian_beach.mp3'],
  html5: true,
  volume: volumes.music * SONG_LEVEL,
});
let song = null;                  // the song's one sound, always resumed: never a second copy
music.on('play', (id) => {
  const element = music._soundById(id)?._node;     // Howler's audio element for it
  if (element) element.loop = true;
});
// A tab can't start the song before the first click or key press; Howler says 'unlock' then.
// (Howler can report a blocked start more than once: this is the only place that retries.)
music.on('unlock', () => startMusic());

const TAKES = { firework: 4 };    // sounds with several takes: firework_0 ... firework_3
// the car select's ready to go (UI/Play, UI/StartRace) and the stars after a race (UI/Reward_Star1..3)
const LATER = ['play', 'start_race', 'star_1', 'star_2', 'star_3'];

/** The menu sounds (the loading screen waits for these); the other sounds load after them. */
export function loadSounds() {
  const menu = Promise.all(['navigate', 'select', 'back', 'alert'].map((name) => loadEffect(name, ['opus', 'wav'])));
  menu.catch(() => {}).then(() => {
    for (const name of LATER) loadEffect(name, ['opus', 'wav']).catch((e) => console.warn(e));
    for (const [name, count] of Object.entries(TAKES)) {
      for (let i = 0; i < count; i++) loadEffect(`${name}_${i}`, ['opus', 'mp3']).catch((e) => console.warn(e));
    }
  });
  return menu;
}

/** One menu sound, Opus first; a browser that can't decode that gets the WAV. */
function loadEffect(name, formats) {
  return new Promise((resolve, reject) => {
    const howl = new Howl({
      src: formats.map((format) => `assets/sounds/${name}.${format}`),
      volume: volumes.effects,
      onload: () => {
        effects[name] = howl;
        resolve();
      },
      onloaderror: (id, error) => {
        howl.unload();
        if (formats.length > 1) loadEffect(name, formats.slice(1)).then(resolve, reject);
        else reject(new Error(`sounds/${name}: ${error}`));
      },
    });
  });
}

/** The player's volume for 'effects' or 'music', 0 to 1. */
export function volume(kind) {
  return volumes[kind];
}

/** Sets the effects or music volume straight away, and keeps it for next time. */
export function setVolume(kind, value) {
  volumes[kind] = value;
  if (kind === 'music') music.volume(value * SONG_LEVEL);
  else for (const howl of Object.values(effects)) howl.volume(value);
  try {
    localStorage.setItem(SAVED, JSON.stringify(volumes));
  } catch { /* storage is off: it lasts until the page closes */ }
}

function loadVolumes() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(SAVED));
  } catch { /* nothing kept */ }
  const valid = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : DEFAULT_VOLUME);
  return { effects: valid(saved?.effects), music: valid(saved?.music) };
}

/** Starts the menu song, or resumes its one sound (nothing happens while it plays). */
export function startMusic() {
  if (song === null) song = music.play();
  else music.play(song);
}

/** Try to start the sound (it works from a click or key press, or where the browser allows it). */
export function unlock() {
  if (Howler.ctx?.state === 'suspended') Howler.ctx.resume().catch(() => {});
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true });

/** True while the browser still holds the sound back. */
export function soundLocked() {
  return Howler.ctx?.state !== 'running';
}

/** Plays a sound; one with several takes plays one of them. */
export function play(name) {
  if (soundLocked()) return;      // no backlog of held-back sounds
  const takes = TAKES[name];
  effects[takes ? `${name}_${Math.floor(Math.random() * takes)}` : name]?.play();
}
