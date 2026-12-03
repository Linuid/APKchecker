// LAN Multiplayer: hosting a game on this device. start() has the device's hub listen (lan/lan.js)
// and starts the room server in a worker (lan/host-worker.js) connected to it; this device's own
// player then joins like any other, on the loopback (url). stop() ends the worker first, so the hub
// tells every player "host left" (their games go back to the LAN screen at once: net/client.js),
// then the hub.
import { hostStart, hostStop } from './lan.js';

const READY_WAIT = 10000;            // ms for the worker to load the rooms and reach the hub

export class LanHost {
  constructor() {
    this.worker = null;
    this.info = null;                // what start() gave: { url, port, addresses }
    this.starting = null;
    this.run = 0;                    // each start's number: a stop() meanwhile gives that start up
    this.onFail = null;              // (message) => the room server stopped after it had started
  }

  get running() {
    return Boolean(this.info);
  }

  /** Hosts (once): resolves with { url (this device's player's WebSocket), port, addresses (this
   * device's on its networks, for the lobby to show) }. Fails with error.code 'host'. */
  start() {
    if (this.info) return Promise.resolve(this.info);
    this.starting ??= this.#start().finally(() => { this.starting = null; });
    return this.starting;
  }

  async #start() {
    const run = ++this.run;
    let hub;
    try {
      hub = await hostStart();
    } catch (error) {
      throw Object.assign(error, { code: 'host' });   // (the "Can't Host" box)
    }
    const { port, token, addresses } = hub;
    if (run !== this.run) {                       // stopped meanwhile: so is the hub
      await hostStop().catch(() => {});
      throw Object.assign(new Error('Stopped hosting.'), { code: 'host' });
    }
    const worker = new Worker(new URL('./host-worker.js', import.meta.url), { type: 'module', name: 'lan-host' });
    this.worker = worker;
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The LAN host did not start in time.')), READY_WAIT);
        worker.onmessage = ({ data }) => {
          if (data?.t !== 'ready' && data?.t !== 'error') return;
          clearTimeout(timer);
          if (data.t === 'ready') resolve();
          else reject(new Error(data.message));
        };
        worker.onerror = (e) => {
          clearTimeout(timer);
          reject(new Error(e.message || 'The LAN host could not start.'));
        };
        worker.postMessage({ t: 'start', hub: `ws://127.0.0.1:${port}/hub?token=${token}`, base: document.baseURI });
      });
    } catch (error) {
      if (run === this.run) await this.stop();
      throw Object.assign(error, { code: 'host' });
    }
    if (run !== this.run) throw Object.assign(new Error('Stopped hosting.'), { code: 'host' });
    worker.onmessage = ({ data }) => {
      if (data?.t === 'error') this.#failed(data.message);
    };
    worker.onerror = (e) => this.#failed(e.message);
    this.info = { url: `ws://127.0.0.1:${port}/net`, port, addresses: addresses ?? [] };
    return this.info;
  }

  /** Stops hosting: every player is hung up on. */
  async stop() {
    this.run++;
    const worker = this.worker;
    this.worker = null;
    this.info = null;
    worker?.terminate();
    try {
      await hostStop();
    } catch (error) {
      console.warn('lan: stopping the hub:', error);
    }
  }

  #failed(message) {
    if (!this.worker) return;
    console.warn('lan: the host stopped:', message);
    this.onFail?.(message);
  }
}
