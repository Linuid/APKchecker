// The network panel of an online race: how the connection and the other cars' states are doing,
// for players who want to know why a race feels the way it does, and for tuning on phones. F8
// shows or hides it on a keyboard; on a phone (or with a mouse) the online pause menu has a
// "Network" button for it. The choice is kept (localStorage bbr.netPanel).
//   transport  the fast lane's way: webrtc (UDP-like) or ws (the WebSocket's TCP)
//   ping       the round trip to the server (ms, median); jitter: how unevenly the states come (ms)
//   in / out   fast packets a second (and KB a second in); lost: their share lost on the way;
//              late: come after a newer one
//   predict    how far the other cars are carried on from their last state to now (ms, mean)
//   fix        corrections a second and their mean size (m); jumps: cars put there at once
//   offset     how far the drawn cars are from their bodies now (m, mean): corrections fading out
//   follow     cars following their states (a crash, a spin) and how far behind (ms)
//   hits       shots of others that hit here / refused; claims: this browser's hits on others
import { pressable } from '../game-button.js';

const KEY = 'bbr.netPanel';
const EVERY = 0.25;                 // s between two updates of the text

export class NetPanel {
  /** parent: the race's HUD element; net: the race's NetRace. */
  constructor(parent, net) {
    this.net = net;
    this.time = 0;
    this.frames = 0;
    this.element = document.createElement('pre');
    this.element.className = 'net-panel';
    parent.append(this.element);
    style();
    this.shown = false;
    try { this.shown = localStorage.getItem(KEY) === '1'; } catch { /* no storage: hidden */ }
    this.element.hidden = !this.shown;
    this.onKey = (e) => {
      if (e.key !== 'F8' || e.repeat) return;
      e.preventDefault();
      this.toggle();
    };
    addEventListener('keydown', this.onKey);
    // the online pause menu's button (phones, mice)
    const pause = document.querySelector('#pause');
    if (pause) {
      this.button = document.createElement('button');
      this.button.className = 'net-panel-button';
      this.button.type = 'button';
      // pressed as the game's buttons are (pointer down, then up on it: a mouse or a finger)
      pressable(this.button, () => this.toggle());
      this.button.addEventListener('pointerdown', (e) => e.stopPropagation());
      pause.append(this.button);
      this.#label();
    }
  }

  toggle(on = !this.shown) {
    this.shown = on;
    this.element.hidden = !on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not kept */ }
    if (on) this.net.resetStats?.();
    this.#label();
  }

  #label() {
    if (this.button) this.button.textContent = this.shown ? 'Network: on' : 'Network: off';
  }

  /** Each frame drawn (dt: its time). */
  update(dt) {
    this.frames++;
    this.time += dt;
    if (!this.shown || this.time < EVERY) return;
    const fps = this.frames / this.time;
    this.time = 0;
    this.frames = 0;
    const s = this.net.stats();
    this.element.textContent = [
      `${s.transport}  ping ${s.ping} ms  jitter ${s.jitter} ms  ${fps.toFixed(0)} fps`,
      `in ${s.packetsIn}/s ${s.kbIn} KB/s  out ${s.packetsOut}/s  lost ${s.lostShare}%  late ${s.late}`,
      `predict ${s.prediction} ms  age ${s.age} ms  cars ${s.cars}`,
      `fix ${s.corrections}/s ~${s.correction} m  jumps ${s.snaps}  offset ${s.offset} m`,
      `follow ${s.following}${s.following ? ` (${s.delay} ms)` : ''}  hits ${s.hits}/${s.refused}  claims ${s.claims}`,
    ].join('\n');
  }

  dispose() {
    removeEventListener('keydown', this.onKey);
    this.element.remove();
    this.button?.remove();
  }
}

/** The panel's look, once: small type in a dark box at the top, under the lap line (clear of the
 * place and the power-up buttons); the button in the pause menu's top right corner. */
function style() {
  if (document.getElementById('net-panel-style')) return;
  const css = document.createElement('style');
  css.id = 'net-panel-style';
  css.textContent = `
.net-panel { position: absolute; left: 50%; transform: translateX(-50%); top: calc(env(safe-area-inset-top) + 13vh);
  margin: 0; padding: 6px 8px; z-index: 20; pointer-events: none; font: 11px/1.35 ui-monospace, Consolas, monospace;
  color: #e8f6ff; background: rgba(0, 0, 0, 0.55); border-radius: 6px; white-space: pre; }
.net-panel[hidden] { display: none; }
.net-panel-button { position: absolute; right: max(10px, env(safe-area-inset-right)); top: max(10px, env(safe-area-inset-top));
  z-index: 5; padding: 8px 12px; font: 600 13px/1 system-ui, sans-serif; color: #fff; background: rgba(0, 0, 0, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.45); border-radius: 6px; cursor: pointer; pointer-events: auto; touch-action: manipulation; }
#pause:not(.is-online) .net-panel-button { display: none; }
`;
  document.head.append(css);
}
