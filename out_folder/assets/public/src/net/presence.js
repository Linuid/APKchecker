// The players online: how many pages of the game are open right now, from the game's server. The
// page keeps a small connection of its own to /net (hello with presence; server/online.js counts
// the pages by their tab id, so this tab's online-mode connection doesn't count it twice) and the
// server sends the count whenever it changes, at most once a second. Every .players-online badge
// shows it ("12 Players Online"); they stay hidden while the server can't be reached (offline, or
// the game served without its server), and the connection tries again, less often each time.
import { serverUrl } from './server-url.js';

/** This page's id, the same for all its connections (NetClient's hello brings it too). */
export const TAB = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('');

const RETRY = [2000, 5000, 10000, 30000, 60000];      // ms before each new try, then the last again

export class Presence {
  constructor() {
    this.count = null;               // the pages open, as last heard (null: not heard)
    this.socket = null;
    this.tries = 0;
    this.timer = null;
    this.onChange = null;            // (count or null)
    addEventListener('online', () => {       // the network is back: try now
      if (!this.socket) this.#connect();
    });
  }

  start() {
    if (!this.socket && !this.timer) this.#connect();
    return this;
  }

  #connect() {
    clearTimeout(this.timer);
    this.timer = null;
    if (typeof WebSocket === 'undefined' || location.protocol === 'file:') return;
    let socket;
    try {
      socket = new WebSocket(serverUrl());
    } catch {
      this.#retry();
      return;
    }
    this.socket = socket;
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ t: 'hello', name: '', version: 1, tab: TAB, presence: true }));
    });
    socket.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg?.t === 'online' && Number.isInteger(msg.count) && msg.count >= 0) {
        this.tries = 0;
        this.#show(msg.count);
      }
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.#show(null);
      this.#retry();
    });
  }

  #retry() {
    const wait = RETRY[Math.min(this.tries++, RETRY.length - 1)];
    this.timer = setTimeout(() => this.#connect(), wait);
  }

  #show(count) {
    if (count === this.count) return;
    this.count = count;
    for (const badge of document.querySelectorAll('.players-online')) {
      badge.hidden = count === null;
      if (count === null) continue;
      badge.querySelector('.players-online__count').textContent = count.toLocaleString('en-US');
      badge.querySelector('.players-online__label').textContent = count === 1 ? 'Player Online' : 'Players Online';
    }
    this.onChange?.(count);
  }
}
