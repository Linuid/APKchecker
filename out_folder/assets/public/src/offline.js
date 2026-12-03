// Keeps the game on the device like an installed app (with sw.js). The first start downloads
// and stores everything the menus and the races need before the home screen shows, then the
// tracks one after the other in the background; after that the game starts and plays from the
// device, offline too, and an update downloads only the files that changed. Without a service
// worker (a plain http address other than localhost), the game loads from the server as before.
// The Android and Windows apps have every file inside them: no worker there (net/server-url.js).
import { inApp } from './net/server-url.js';

const CONCURRENCY = 4;

export class OfflineFiles {
  constructor(files) {
    this.files = files;              // { path: [version, size, group] }, or null without the worker
    this.pending = new Map();        // message id -> resolve
    this.next = 1;
  }

  /** Registers the service worker and fetches the list of the game's files through it. */
  static async start() {
    if (inApp() || !('serviceWorker' in navigator) || !window.isSecureContext) return new OfflineFiles(null);
    try {
      await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        // the first start: the worker takes the page over as it activates
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
          setTimeout(resolve, 3000);
        });
      }
      if (!navigator.serviceWorker.controller) return new OfflineFiles(null);
      const response = await fetch('asset-list.json');
      if (!response.ok) throw new Error(`asset-list.json: ${response.status}`);
      const offline = new OfflineFiles((await response.json()).files);
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data?.type === 'missing') offline.pending.get(e.data.id)?.(e.data.paths);
      });
      return offline;
    } catch (error) {
      console.warn('offline files:', error);
      return new OfflineFiles(null);
    }
  }

  get enabled() {
    return this.files !== null;
  }

  /** The files of these groups ('core', 'lib', 'track:<id>' or 'track' for every track's) the
   * device doesn't hold yet, biggest last. */
  async missing(groups) {
    if (!this.enabled) return [];
    const wanted = Object.keys(this.files).filter((path) => {
      const group = this.files[path][2];
      return groups.includes(group) || (groups.includes('track') && group.startsWith('track:'));
    });
    const id = this.next++;
    const paths = await new Promise((resolve) => {
      this.pending.set(id, resolve);
      navigator.serviceWorker.controller.postMessage({ type: 'missing', id, paths: wanted });
      setTimeout(() => resolve(wanted), 10000);            // the worker didn't answer: take them all
    });
    this.pending.delete(id);
    return paths.sort((a, b) => this.files[a][1] - this.files[b][1]);
  }

  /** Downloads files (the worker stores them): onProgress(bytes done, bytes in all). */
  async download(paths, onProgress = () => {}) {
    const total = paths.reduce((sum, path) => sum + this.files[path][1], 0);
    let done = 0;
    const queue = [...paths];
    const worker = async () => {
      while (queue.length) {
        const path = queue.shift();
        try {
          const response = await fetch(path.split('/').map(encodeURIComponent).join('/'));
          await response.arrayBuffer();                    // stored by the worker as it comes
        } catch (error) {
          console.warn(`download ${path}:`, error);
        }
        done += this.files[path][1];
        onProgress(done, total);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  /** The tracks the device doesn't hold yet, one track at a time, telling `status` how far it is. */
  async downloadTracks(status) {
    const paths = await this.missing(['track']);
    if (!paths.length) return;
    const tracks = [...new Set(paths.map((p) => this.files[p][2]))];
    for (let i = 0; i < tracks.length; i++) {
      const own = paths.filter((p) => this.files[p][2] === tracks[i]);
      await this.download(own, (done, total) => status(i, tracks.length, done / total));
    }
    status(tracks.length, tracks.length, 1);
  }
}
