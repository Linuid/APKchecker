// LAN Multiplayer: loads the online server's rooms (server/online.js, the very file the live server
// runs) into the host's worker. A browser can't import what online.js imports (Node's modules, the
// ws package, the server's other files), so this fetches its text, points those imports at the
// stand-ins (lan/node-shims.js) and imports the result from a Blob. Only the imports listed in
// STAND_INS are known: one online.js gains later stops the LAN host with its name (add its stand-in
// to node-shims.js), rather than failing somewhere in a race. The files online.js reads (the cars,
// tracks and cups) are fetched first and handed to the stand-in readFileSync.
import { installGlobals, preload } from './node-shims.js';

const STAND_INS = new Set(['node:crypto', 'node:fs', 'node:path', 'ws', './fast-lane.js', './hand-over.js', './net-emulation.js']);
// import ... from 'x' (also over several lines) and import 'x', at a line's start
const IMPORT = /^([ \t]*import\s+(?:[^'";]*?\s*from\s*)?)(['"])([^'"\n]+)\2/gm;

/** The game files online.js reads (garage and quick_race are needed; it does without the others). */
export const SERVER_FILES = ['assets/ui/garage.json', 'assets/ui/quick_race.json', 'assets/ui/cups.json', 'version.json'];

/** online.js's source with its imports pointed at the stand-ins' module (shimUrl). */
export function rewriteImports(source, shimUrl) {
  return source.replace(IMPORT, (all, head, quote, specifier) => {
    if (!STAND_INS.has(specifier)) throw new Error(`online.js imports "${specifier}", which the LAN host has no stand-in for`);
    return `${head}'${shimUrl}'`;
  });
}

/** The online server's Online class, loaded from the game's files at `base` (the page's address). */
export async function loadOnline({ base }) {
  const get = async (path) => {
    const response = await fetch(new URL(path, base));
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.text();
  };
  const [source, ...found] = await Promise.all([get('server/online.js'), ...SERVER_FILES.map((path) => get(path).then((text) => [path, text], () => null))]);
  preload(Object.fromEntries(found.filter(Boolean)));
  installGlobals();
  const code = `${rewriteImports(source, new URL('./node-shims.js', import.meta.url).href)}\n//# sourceURL=lan-online.js\n`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    return (await import(url)).Online;
  } finally {
    URL.revokeObjectURL(url);
  }
}
