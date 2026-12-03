// ammo.js: Bullet, the physics engine the game itself uses, compiled to WebAssembly
// (vendor/ammo, zlib licence). Loaded the first time a race needs it, then kept.
let ready = null;

/** The Ammo module (a promise). */
export function loadAmmo() {
  ready ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/ammo/ammo.wasm.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('vendor/ammo/ammo.wasm.js could not load'));
    document.head.append(script);
  }).then(() => window.Ammo({ locateFile: (file) => `vendor/ammo/${file}` }));
  return ready;
}
