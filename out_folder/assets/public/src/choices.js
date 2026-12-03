// What the player last picked for a quick race, kept for next time in this browser (like the
// game's profile: the track, the car, the driver, and the paint of each car).
const SAVED = 'bbr.quickRace';

/** { track, car, driver, paints: { car: paint } }, all optional. */
export function loadChoices() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED));
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

/** Keeps these choices along with the others. */
export function saveChoices(patch) {
  const choices = { ...loadChoices(), ...patch };
  try {
    localStorage.setItem(SAVED, JSON.stringify(choices));
  } catch { /* storage is off: they last until the page closes */ }
}
