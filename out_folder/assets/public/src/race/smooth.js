// The game's SmoothCD (used by its input manager and its AI drivers): a critically damped spring
// that moves a value towards a target without overshooting; omega sets how quickly (2 / the
// smooth time). state: { value, velocity }, changed in place; returns the new value.
export function smoothCD(state, target, dt, omega) {
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = state.value - target;
  const temp = (state.velocity + omega * change) * dt;
  state.velocity = (state.velocity - omega * temp) * exp;
  state.value = target + (change + temp) * exp;
  return state.value;
}
