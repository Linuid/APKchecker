// What kind of device the game runs on, for the phone's controls and graphics.
// - touchFirst: a phone or tablet: the Android app (Capacitor), or a browser whose main pointer
//   is a finger. The touch HUD is on from the first race and the graphics start lighter.
// - hasTouch(): any touch screen (a laptop's too): the Controls screen shows the touch and tilt
//   part, and touching the screen in a race brings the touch HUD up.

export const nativeApp = Boolean(globalThis.Capacitor?.isNativePlatform?.());

export const touchFirst = nativeApp || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

export function hasTouch() {
  return touchFirst || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
}
