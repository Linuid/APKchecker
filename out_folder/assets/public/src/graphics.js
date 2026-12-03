// The game's graphics settings: its ConfigDB parameters, starting from the values its PC version
// uses on a strong computer (device "WinStore High"), and kept in this browser. Screens change
// them with set(); whatever draws listens with onChange().
// A phone or tablet (device.js touchFirst: the Android app, or a browser driven by a finger) starts
// lighter, as the game picks a profile for each device (ConfigDB Devices); these are also what its
// Defaults buttons put back there:
// - a mid-range phone: the game's "AndroidOgles3QuadCore" (Effects/ColorCorrection off,
//   Gfx/ShaderLOD 1: the cars' blob shadows instead of shadow maps), Composer/DisplayScale 0.75
//   (the game's own value for its Metal iPhones and iPads: WebGL on a phone costs more than the
//   game's engine) and Composer/ShadowDetail at its least, 0.5;
// - a low-end one (2 GB or less, or 4 cores or fewer: GUESS where the line is): the game's
//   "AndroidOgles3DualCore" (no LensWater, ColorCorrection or water normal map, ShaderLOD 2,
//   Scene/Complexity 1, half-size textures) and DisplayScale 0.6 (GUESS).
import { touchFirst } from './device.js';

const SAVED = 'bbr.graphics';

const PC = {
  displayScale: 1,          // Composer/DisplayScale, 0.5 to 1: resolution of the 3D picture
  shadowDetail: 0.7071,     // Composer/ShadowDetail, 0.5 to 1
  safeZone: 1,              // Gfx/SafeZone, 0.9 to 1: share of the screen the menus use
  flipInterval: 1,          // Gfx/FlipInterval: a new picture every screen refresh (1) or every other one (2)
  shaderLod: 0,             // Gfx/ShaderLOD: 0 high, 1 medium, 2 low
  sceneComplexity: 2,       // Scene/Complexity: 0 low to 2 high
  lowModelLod: false,       // Gfx/LowModelLOD
  lowTextureLod: false,     // Gfx/LowTextureLOD: textures at half their size
  waterReflection: true,    // Water/Reflection: the scene mirrored in the water (else the sky cube map)
  waterNormalMap: true,     // Water/NormalMap: small ripples on the surface
  waterDetail: 1,           // Water/Detail: 1, or 0.5 for a water mesh half as fine
  waterWakes: true,         // Water/Wakes
  lensWater: true,          // Effects/LensWater
  radialBlur: true,         // Effects/RadialBlur
  colorCorrection: true,    // Effects/ColorCorrection
  ssao: false,              // Effects/SSAO
};
const PHONE = { displayScale: 0.75, shadowDetail: 0.5, shaderLod: 1, colorCorrection: false };
const LOW_END_PHONE = {
  displayScale: 0.6, shadowDetail: 0.5, shaderLod: 2, sceneComplexity: 1, colorCorrection: false,
  lensWater: false, waterNormalMap: false, lowTextureLod: true,
};
const lowEnd = (navigator.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 4;
export const DEFAULTS = touchFirst ? { ...PC, ...(lowEnd ? LOW_END_PHONE : PHONE) } : PC;
const RANGES = {
  displayScale: [0.5, 1], shadowDetail: [0.5, 1], safeZone: [0.9, 1], flipInterval: [1, 2],
  shaderLod: [0, 2], sceneComplexity: [0, 2], waterDetail: [0.5, 1],
};
// what the two Defaults buttons put back (the game's SetDefaultSettings "Graphics" and "AdvancedGraphics")
export const GROUPS = {
  graphics: ['displayScale'],
  advanced: ['shadowDetail', 'waterNormalMap', 'waterDetail', 'waterReflection', 'waterWakes', 'lensWater',
    'radialBlur', 'colorCorrection', 'ssao', 'lowModelLod', 'lowTextureLod', 'shaderLod', 'flipInterval', 'sceneComplexity'],
};

const values = load();
const listeners = new Set();

export function get(key) {
  return values[key];
}

export function set(key, value) {
  if (values[key] === value) return;
  values[key] = value;
  try {
    localStorage.setItem(SAVED, JSON.stringify(values));
  } catch { /* storage is off: it lasts until the page closes */ }
  for (const listener of listeners) listener(key, value);
}

export function restoreDefaults(group) {
  for (const key of GROUPS[group]) set(key, DEFAULTS[key]);
}

/** Calls listener(key, value) after every change. */
export function onChange(listener) {
  listeners.add(listener);
}

function load() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SAVED)) ?? {};
  } catch { /* nothing kept */ }
  const out = { ...DEFAULTS };
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = saved[key];
    if (typeof value !== typeof fallback || (typeof value === 'number' && !Number.isFinite(value))) continue;
    const [min, max] = RANGES[key] ?? [];
    out[key] = min === undefined ? value : Math.min(Math.max(value, min), max);
  }
  return out;
}
