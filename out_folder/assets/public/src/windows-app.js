// The Windows app (BBR WINDOWS: Tauri 2, the game in Microsoft's WebView2) and its graphics card
// choice. WebView2 draws on the card it is started on, so the app picks it when it starts: Automatic
// (Windows decides) or one of the computer's cards (the app finds them with DXGI and starts WebView2
// with Chromium's --use-adapter-luid). A new choice is kept in the app's settings and the app
// restarts on it. The website and the Android app never call these (net/server-url.js windowsApp()).
import { windowsApp } from './net/server-url.js';

const invoke = (command, args) => globalThis.__TAURI_INTERNALS__.invoke(command, args);

/** The computer's graphics cards and the app's choice, or null outside the Windows app:
 * { choice, started: 'auto' or a card's key (started: the one this run uses),
 *   adapters: [{ key, name, vramMb, highPerformance, powerSaving }] } */
export async function gpuInfo() {
  if (!windowsApp()) return null;
  try {
    return await invoke('gpu_info');
  } catch (error) {
    console.warn('gpu info:', error);
    return null;
  }
}

/** Keeps the choice ('auto' or a card's key). The app restarts on it a moment later when it isn't
 * the card it runs on now: resolves to true then. */
export function setGpu(choice) {
  return invoke('set_gpu', { choice });
}
