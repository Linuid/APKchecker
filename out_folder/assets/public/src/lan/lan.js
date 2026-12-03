// LAN Multiplayer: what the device does for it, whichever device it is. A LAN game needs a hub
// (the host's small server that takes the players' connections) and a finder (it hears the games'
// beacons on the LAN), which a page can't have by itself: the Android app has them in Java (its
// Lan plugin), the Windows app in Rust (its lan_* commands), and the game on this computer's
// localhost gets them from start.bat's server (server/lan-hub.js, on /lan/...). On the website
// there are none: lanSupport() is null and the main menu says LAN is in the apps.
//   hostStart() -> { port, token, addresses }   the hub listens (lan/host.js connects its worker)
//   hostStop()                                  every player and the worker hung up on
//   games() -> [{ code, name, host, hostDriver, players, max, track, phase, open, ..., address, port }]
//                                               the games heard lately (it listens from the first call)
//   stopLooking(), addresses() -> ['192.168.1.20', ...]
import { windowsApp } from '../net/server-url.js';

export const LAN_PORT = 41730;       // the hub's port (or the next free one: the beacon says which)

/** 'android', 'windows', 'local' (start.bat's game, on this computer's localhost) or null. */
export function lanSupport() {
  if (globalThis.Capacitor?.isNativePlatform?.()) return 'android';
  if (windowsApp()) return 'windows';
  if (['localhost', '127.0.0.1'].includes(globalThis.location?.hostname)) return 'local';
  return null;
}

const invoke = (command) => globalThis.__TAURI_INTERNALS__.invoke(command);
const plugin = () => globalThis.Capacitor.Plugins.Lan;

async function local(path, post = false) {
  const response = await fetch(`/lan/${path}`, post ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' } : {});
  if (!response.ok) throw new Error(`LAN on this computer: ${response.status} (an older start.bat server?)`);
  return response.json();
}

const DEVICES = {
  windows: {
    hostStart: () => invoke('lan_host_start'),
    hostStop: () => invoke('lan_host_stop'),
    games: () => invoke('lan_games'),
    stopLooking: () => invoke('lan_stop_looking'),
    addresses: () => invoke('lan_addresses'),
  },
  android: {
    hostStart: () => plugin().hostStart(),
    hostStop: () => plugin().hostStop(),
    games: async () => (await plugin().games()).games,
    stopLooking: () => plugin().stopLooking(),
    addresses: async () => (await plugin().addresses()).addresses,
  },
  local: {
    hostStart: () => local('host-start', true),
    hostStop: () => local('host-stop', true),
    games: async () => (await local('games')).games,
    stopLooking: () => local('stop-looking', true),
    addresses: async () => (await local('addresses')).addresses,
  },
};

function device() {
  const found = DEVICES[lanSupport()];
  if (!found) throw Object.assign(new Error('LAN Multiplayer is in the Android and Windows apps.'), { code: 'no-lan' });
  return found;
}

/** What the device answers; a refusal as an Error with its words (the Windows app's commands
 * reject with a plain string). */
async function ask(fn) {
  try {
    return await fn();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error?.message ?? error));
  }
}

export const hostStart = () => ask(() => device().hostStart());
export const hostStop = () => ask(() => device().hostStop());
export const stopLooking = () => ask(() => device().stopLooking());
export const addresses = async () => (await ask(() => device().addresses())) ?? [];

export async function games() {
  const list = await ask(() => device().games());
  return Array.isArray(list) ? list : [];
}

/** The WebSocket of a game's room server, as a player connects to it. */
export function playerUrl(address, port = LAN_PORT) {
  return `ws://${address}:${port}/net`;
}

/** An address as a player types it ('192.168.1.20', or with its port: '192.168.1.20:41731'):
 * { address, port }, or null if it isn't one. */
export function parseAddress(text) {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(String(text ?? '').trim());
  if (!match || match[1].split('.').some((part) => Number(part) > 255)) return null;
  const port = match[2] ? Number(match[2]) : LAN_PORT;
  return port > 0 && port < 65536 ? { address: match[1], port } : null;
}

/** How the lobby shows a host's address: its port only when it isn't the usual one. */
export function showAddress(address, port = LAN_PORT) {
  return port === LAN_PORT ? address : `${address}:${port}`;
}
