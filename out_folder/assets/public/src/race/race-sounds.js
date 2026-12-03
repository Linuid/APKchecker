// The power-ups' sounds in a race: the game's FMOD events, recorded from its sound bank by
// 9_web_assets.py (powerups.json sounds), played with Howler where they happen.
// - A 3D event fades with distance as the game's FMOD spatializer fades it: full up to the event's
//   min distance, then down (linear squared) to nothing at its max distance, and pans between the
//   ears by where it is from the camera. The game plays some sounds only for the player's own
//   car (the crate's pop, a car effect's start); those play at full volume.
// - A looping event (a missile in flight, a siren) plays until its effect stops it, following
//   what makes it; the recordings loop seamlessly.
// Volume is the player's effects volume (the Audio screen).
import { soundLocked, volume } from '../sound.js';

const { Howl } = window;
const FADE_OUT = 0.15;       // seconds a stopped loop takes to fade

export class RaceSounds {
  /** sounds: powerups.json's sounds, { event: { file, loop, is3D, minDistance, maxDistance } }. */
  constructor(sounds) {
    this.sounds = sounds;
    this.howls = new Map();
    this.playing = new Set();          // { event, howl, id, where, info, gain }
    this.listener = { p: [0, 0, 0], right: [1, 0, 0] };
    for (const event of Object.keys(sounds)) this.#howl(event);
  }

  #howl(event) {
    if (!this.howls.has(event)) {
      const info = this.sounds[event];
      if (!info) return null;
      this.howls.set(event, new Howl({ src: [`assets/${info.file}.opus`, `assets/${info.file}.mp3`], loop: info.loop, preload: true }));
    }
    return this.howls.get(event);
  }

  /** Resolves once every sound has loaded (or failed to), or after `timeout` ms. */
  ready(timeout = 20000) {
    const waits = [...this.howls.values()].map((howl) => (howl.state() === 'loaded' ? null : new Promise((resolve) => {
      howl.once('load', resolve);
      howl.once('loaderror', resolve);
    })));
    return Promise.race([Promise.all(waits), new Promise((resolve) => setTimeout(resolve, timeout))]);
  }

  /** Plays an event where `where` is: game coordinates [x, y, z], a function returning them (a
   * moving source), or null (at the listener, full volume). Returns a handle with stop(). */
  play(event, where = null, gain = 1) {
    const info = this.sounds[event];
    const howl = info && this.#howl(event);
    if (!howl || soundLocked()) return NONE;
    const id = howl.play();
    const sound = { event, howl, id, where, info, gain };
    this.playing.add(sound);
    this.#place(sound);
    if (!info.loop) howl.once('end', () => this.playing.delete(sound), id);
    return {
      stop: () => {
        if (!this.playing.has(sound)) return;
        this.playing.delete(sound);
        howl.fade(howl.volume(id), 0, FADE_OUT * 1000, id);
        howl.once('fade', () => howl.stop(id), id);
      },
      move: (to) => { sound.where = to; },
      volume: (gain) => { sound.gain = gain; },
    };
  }

  /** Each frame: the camera (the listener) in game coordinates, then every sound placed again. */
  update(position, right) {
    this.listener.p = position;
    this.listener.right = right;
    for (const sound of this.playing) this.#place(sound);
  }

  #place(sound) {
    const { info, howl, id } = sound;
    let gain = sound.gain * volume('effects');
    let pan = 0;
    const where = typeof sound.where === 'function' ? sound.where() : sound.where;
    if (where && info.is3D) {
      const d = [where[0] - this.listener.p[0], where[1] - this.listener.p[1], where[2] - this.listener.p[2]];
      const distance = Math.hypot(...d);
      const { minDistance: near, maxDistance: far } = info;
      if (distance > near) {
        const t = far > near ? Math.min(1, (distance - near) / (far - near)) : 1;
        gain *= (1 - t) * (1 - t);
      }
      if (distance > 1e-3) {
        const r = this.listener.right;
        pan = Math.max(-1, Math.min(1, (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / distance));
      }
    }
    howl.volume(gain, id);
    howl.stereo(pan * 0.8, id);
  }

  /** The pause menu: every sound stops where it is (on), and goes on from there (off). */
  pause(on) {
    for (const sound of this.playing) {
      if (on) sound.howl.pause(sound.id);
      else sound.howl.play(sound.id);
    }
  }

  /** Stops everything (the race is over). */
  stopAll() {
    for (const sound of this.playing) sound.howl.stop(sound.id);
    this.playing.clear();
  }

  dispose() {
    this.stopAll();
    for (const howl of this.howls.values()) howl.unload();
    this.howls.clear();
  }
}

const NONE = { stop() {}, move() {}, volume() {} };
