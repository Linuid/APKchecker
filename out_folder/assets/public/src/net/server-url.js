// Where the game's online server is. On the website it is the page's own server (/net next to the
// page, wss: on an https: page), as always. In the Android app (Capacitor: the page comes from the
// app itself, https://localhost, with every game file inside) and in the Windows app (Tauri: the
// page comes from the app's files at http://game.localhost/ in WebView2) it is the live server,
// beachbuggy.someless.top; the apps also keep no service worker (offline.js: the files are local).

/** The live site: the app's online server, and the address its join links open. */
export const SITE = 'https://beachbuggy.someless.top/';

/** True inside the Windows app (Tauri puts its __TAURI_INTERNALS__ in the page before any script). */
export function windowsApp() {
  return Boolean(globalThis.__TAURI_INTERNALS__);
}

/** True inside the Android app (Capacitor's WebView) or the Windows app, false on the website. */
export function inApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.()) || windowsApp();
}

/** The game's address: the page's own on the website, the live site in the app. */
export function siteUrl() {
  return inApp() ? SITE : location.href;
}

/** The server's WebSocket: /net next to the page (wss: on an https: page), the live server's in the app. */
export function serverUrl() {
  const url = new URL('net', siteUrl());
  return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}${url.pathname}`;
}
