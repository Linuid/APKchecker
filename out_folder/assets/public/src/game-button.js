// How the game's buttons (VuGameButtonEntity) take a press, read from its code: held down, a
// button is drawn 5% smaller (ConstantDB UI/PressedButtonSizeReduction); letting go over it
// presses it, sliding off first cancels. The .is-pressed class draws the smaller size.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Mouse and touch: calls onPress when a press on `element` is let go over it. */
export function pressable(element, onPress, canPress = () => true) {
  let held = false;
  const release = (press) => {
    if (!held) return;
    held = false;
    element.classList.remove('is-pressed');
    if (press) onPress();
  };
  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !canPress()) return;
    held = true;
    element.classList.add('is-pressed');
  });
  element.addEventListener('pointerup', () => release(true));
  element.addEventListener('pointerleave', () => release(false));
  element.addEventListener('pointercancel', () => release(false));
}

/** Keyboard and pad: the same press, held for a moment. */
export async function tap(element, onPress) {
  element.classList.add('is-pressed');
  await wait(100);
  element.classList.remove('is-pressed');
  onPress();
}
