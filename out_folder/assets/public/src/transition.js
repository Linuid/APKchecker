// The game's UI transitions, as its VuTransitionComponent runs them (read from the game's code).
//   None           the element is simply there or not (the game's default)
//   Boing          the element's scale follows a damped spring to 1 (showing) or 0 (hiding)
//   OffsetBounce   the same spring slides it in from its hidden offset
//   Offset, Fade   straight (linear) slide or fade over the transition's duration
// Every transition also takes `duration` seconds (default 0.3) to count as finished, whatever
// the spring is doing. The spring is the exact damped-spring step the game uses, so the motion
// is the same at any frame rate. Frequency is in turns per second (the game multiplies its
// AngularFrequency by 2 pi); damping is the ratio, 0.5 unless a screen sets it.

const DEFAULTS = { type: 'None', duration: 0.3, frequency: 2, damping: 0.5, offset: [0, 0] };
const running = new Set();
let last = 0;

/** Position and velocity of a damped spring after dt seconds, pulled towards `target`. */
export function springStep(x, v, target, dt, omega, zeta) {
  if (omega < 1e-4) return [x, v];
  zeta = Math.max(zeta, 0);
  const y = x - target;
  if (zeta > 1.0001) {                                    // over-damped
    const za = -omega * zeta;
    const zb = omega * Math.sqrt(zeta * zeta - 1);
    const z1 = za - zb;
    const z2 = za + zb;
    const e1 = Math.exp(z1 * dt);
    const e2 = Math.exp(z2 * dt);
    const c1 = (v - y * z2) / (-2 * zb);
    const c2 = y - c1;
    return [target + c1 * e1 + c2 * e2, c1 * z1 * e1 + c2 * z2 * e2];
  }
  if (zeta > 0.9999) {                                    // critically damped
    const e = Math.exp(-omega * dt);
    const c2 = v + omega * y;
    return [target + (y + c2 * dt) * e, (c2 - omega * (y + c2 * dt)) * e];
  }
  const alpha = omega * Math.sqrt(1 - zeta * zeta);       // under-damped: it overshoots
  const decay = zeta * omega;
  const e = Math.exp(-decay * dt);
  const cos = Math.cos(alpha * dt);
  const sin = Math.sin(alpha * dt);
  const a = (v + decay * y) / alpha;
  return [target + e * (y * cos + a * sin), e * ((a * alpha - decay * y) * cos - (y * alpha + decay * a) * sin)];
}

export class Transition {
  /** element: what moves; options: type, duration, frequency, damping, offset ([x, y] in
   * layout units, for the Offset types), shown (start fully shown instead of hidden). */
  constructor(element, options = {}) {
    Object.assign(this, DEFAULTS, options);
    this.element = element;
    this.state = options.shown ? 'shown' : 'hidden';      // hidden, in, shown, out
    this.progress = this.value = options.shown ? 1 : 0;   // linear progress, spring position
    this.velocity = 0;
    this.spring = false;
    this.finished = null;
    this.#apply();
  }

  /** Jump straight to shown or hidden, as a screen does for its parts when it opens. */
  set(shown) {
    running.delete(this);
    this.state = shown ? 'shown' : 'hidden';
    this.progress = this.value = shown ? 1 : 0;
    this.velocity = 0;
    this.spring = false;
    this.finished?.();
    this.finished = null;
    this.#apply();
  }

  /** Start showing; resolves when the transition counts as finished. */
  in() {
    return this.#start('in');
  }

  /** Start hiding; resolves when the transition counts as finished. */
  out() {
    return this.#start('out');
  }

  #start(state) {
    this.state = state;
    this.spring = this.type === 'Boing' || this.type === 'OffsetBounce';
    running.add(this);
    if (running.size === 1) {
      last = performance.now();
      requestAnimationFrame(tick);
    }
    return new Promise((resolve) => { this.finished = resolve; });
  }

  update(dt) {
    const step = this.duration > 1.192e-7 ? dt / this.duration : 1;
    if (this.state === 'in') this.progress = Math.min(this.progress + step, 1);
    if (this.state === 'out') this.progress = Math.max(this.progress - step, 0);
    if (this.spring) {
      const target = this.state === 'in' || this.state === 'shown' ? 1 : 0;
      [this.value, this.velocity] = springStep(this.value, this.velocity, target, dt, this.frequency * 2 * Math.PI, this.damping);
      if (target <= 0 && this.value <= 0) {
        this.value = 0;                                  // hiding stops as it reaches nothing
        this.velocity = 0;
      }
      if (Math.abs(this.value - target) < 0.01 && Math.abs(this.velocity) < 0.01) {
        this.value = target;
        this.velocity = 0;
        this.spring = false;
      }
    }
    if (this.state === 'in' && this.progress >= 1) this.#settle('shown');
    if (this.state === 'out' && this.progress <= 0) this.#settle('hidden');
    this.#apply();
    return this.spring || this.state === 'in' || this.state === 'out';
  }

  #settle(state) {
    this.state = state;
    this.finished?.();
    this.finished = null;
  }

  #apply() {
    const style = this.element.style;
    const [x, y] = this.offset;
    switch (this.type) {
      case 'Boing':
        style.scale = String(Math.max(this.value, 1.192e-7));
        break;
      case 'OffsetBounce':
        style.translate = `calc(var(--g) * ${x * (1 - this.value)}) calc(var(--g) * ${y * (1 - this.value)})`;
        break;
      case 'Offset':
        style.translate = `calc(var(--g) * ${x * (1 - this.progress)}) calc(var(--g) * ${y * (1 - this.progress)})`;
        break;
      case 'Fade':
        style.opacity = String(this.progress);
        break;
    }
  }
}

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  for (const t of running) {
    if (!t.update(dt)) running.delete(t);
  }
  if (running.size) requestAnimationFrame(tick);
}
