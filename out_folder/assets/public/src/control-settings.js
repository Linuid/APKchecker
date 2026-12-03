// The game's control settings shown on the Controls screens, with the values its PC version starts
// with (ConstantDB DefaultSettings), kept in this browser. They matter once racing exists.
// The phone's (touch screen) part, as the game's mobile versions have it (its settings manager
// 0x1401957e0; ConstantDB DefaultSettings/Android): TouchMethod, how a touch screen drives: 'tilt'
// (the game's 0, its default: no DefaultSettings entry names one, and an unknown name reads as 0,
// 0x1401960f0), 'touchA' or 'touchB'; SteeringSensitivity 0 to 1 (0.5), how far the device must
// lean for full lock with Tilt.
const SAVED = 'bbr.controls';

export const TOUCH_METHODS = ['tilt', 'touchA', 'touchB'];

export const DEFAULTS = {
  cameraTilt: true,             // CameraTilt: the camera leans with the steering
  autoThrottleGamePad: false,   // AutoThrottleGamePad: the car accelerates by itself with a gamepad
  autoThrottleKeyboard: true,   // AutoThrottleKeyboard: ... and with the keyboard
  touchMethod: 'tilt',          // TouchMethod: Tilt, Touch A or Touch B
  steeringSensitivity: 0.5,     // SteeringSensitivity (Tilt)
};

const values = load();

export function get(key) {
  return values[key];
}

export function set(key, value) {
  values[key] = value;
  try {
    localStorage.setItem(SAVED, JSON.stringify(values));
  } catch { /* storage is off: it lasts until the page closes */ }
}

function load() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SAVED)) ?? {};
  } catch { /* nothing kept */ }
  const out = { ...DEFAULTS };
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = saved[key];
    if (typeof value !== typeof fallback) continue;
    if (key === 'touchMethod' && !TOUCH_METHODS.includes(value)) continue;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = Math.min(Math.max(value, 0), 1);
      continue;
    }
    out[key] = value;
  }
  return out;
}
