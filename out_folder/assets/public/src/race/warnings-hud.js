// The race HUD's warnings and the wrong-way rule, as the game has them (spec: wrongway.md).
//
// WrongWayDetector - VuHumanDriver (0x140044990, run from its tick 0x140043b00) and the car's tick
// (0x140028f70), with ConstantDB HUD WrongWayAngleThreshold / WrongWayInertiaTime /
// WrongWaySpeedThreshold and Car WrongWayRecoveryTime. Only the player's driver has it: the AI
// driver's "wrong way" is always false.
// - The car is going the wrong way while it moves faster than 5 mph, its velocity is more than
//   130 degrees off the direction of the track where it is (its track sector: the racing line
//   there) and its nose points against that direction too (reversing does not count).
// - An inertia timer counts up while it is (1 a second), down while it is not, between 0 and
//   0.5 s: "Wrong Way" is flagged when the timer reaches 0.5 and unflagged when it is back at 0.
//   Nothing counts while the car has finished or its driver is thrown out.
// - While flagged, the car's wrong-way timer counts; past 2 s the car is put back (recovered).
//
// WarningsHud - HUD_Buttons' "Warnings" (VuHUDTextElementEntity types "Wrong Way" and "Out of
// Bounds", 0x14010da10): the string HUD_WrongWay / HUD_OutOfBounds in font HUD_Warning, centred on
// x 540 with its bottom on y 300 of the 1080 x 720 layout. Each fades in and out at 2 a second
// (0.5 s) as the human driver's tick moves the car's warning alpha; "Wrong Way" is held off while
// the car is out of bounds. No blink, no pulse, no sound.
const MPH = 0.44704;
const FADE_RATE = 2;                 // the warnings' alpha per second (0x140043b00)

export const WARNING_CONSTANTS = {
  angleThreshold: 130,               // ConstantDB HUD WrongWayAngleThreshold (degrees)
  inertiaTime: 0.5,                  // ConstantDB HUD WrongWayInertiaTime (s)
  speedThreshold: 5,                 // ConstantDB HUD WrongWaySpeedThreshold (mph)
  recoveryTime: 2,                   // ConstantDB Car WrongWayRecoveryTime (s)
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));

export class WrongWayDetector {
  /** constants: any of WARNING_CONSTANTS to override (e.g. { recoveryTime: physics.recovery.wrongWayTime }). */
  constructor(constants = {}) {
    const c = { ...WARNING_CONSTANTS, ...constants };
    this.cosLimit = Math.cos(c.angleThreshold * Math.PI / 180);   // stored as a cosine by the game
    this.inertia = c.inertiaTime;
    this.minSpeed = c.speedThreshold * MPH;                         // converted to m/s by the game
    this.recoveryTime = c.recoveryTime;
    this.reset();
  }

  /** A new race. (The game does not clear the flag when a car is put back: it dies away.) */
  reset() {
    this.timer = 0;                  // driver+0x4a0
    this.showing = false;            // driver+0x4a4 (isWrongWay)
    this.wrongTime = 0;              // car+0xbd4
    this.fired = false;
  }

  /**
   * One frame. car: the CarPhysics (V and Y in game axes, crashed, autoBrake after the finish);
   * heading: the racing line's direction at the car, as RacingLine.headingAt(s) gives it (the game
   * direction (-sin h, cos h, 0)) or a direction [x, y, z] in game axes; null if unknown.
   * options.active: false to count nothing (finished, thrown out, not racing).
   * Returns { showing, recover }: recover is true once when the car should be put back (the
   * game's ghost after a recovery keeps it from happening again until the flag has died away).
   */
  update(dt, car, heading, { active = true } = {}) {
    let wrong = false;
    if (active && heading != null && !car.crashed && !car.autoBrake) {
      const V = car.V;
      const speed = Math.hypot(V[0], V[1], V[2]);
      if (speed > this.minSpeed) {
        const d = typeof heading === 'number' ? [-Math.sin(heading), Math.cos(heading), 0] : heading;
        const length = Math.hypot(d[0], d[1], d[2]) || 1;
        const along = (d[0] * V[0] + d[1] * V[1] + d[2] * V[2]) / (length * speed);
        const Y = car.Y;
        const facing = d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2];
        wrong = along < this.cosLimit && facing < 0;
      }
    }
    this.timer = Math.min(this.inertia, Math.max(0, this.timer + (wrong ? dt : -dt)));
    if (!this.showing) {
      if (this.timer >= this.inertia) this.showing = true;
    } else if (this.timer <= 0) this.showing = false;
    this.wrongTime = this.showing ? this.wrongTime + dt : 0;
    if (!this.showing) this.fired = false;
    let recover = false;
    if (!this.fired && this.wrongTime > this.recoveryTime) {
      recover = true;
      this.fired = true;
    }
    return { showing: this.showing, recover };
  }
}

export class WarningsHud {
  /** hudElement: the race HUD (#race-hud); strings: the texts (VuStringAsset en). */
  constructor(hudElement, strings = {}) {
    ensureStyles();
    this.root = document.createElement('div');
    this.root.className = 'warnings-hud';
    this.root.hidden = true;
    this.wrongWay = this.#text(strings.wrongWay ?? 'Wrong Way', 'wrong-way');
    this.outOfBounds = this.#text(strings.outOfBounds ?? 'Out of Bounds', 'out-of-bounds');
    hudElement.append(this.root);
    this.alpha = { wrongWay: 0, outOfBounds: 0 };
    this.shown = { wrongWay: -1, outOfBounds: -1 };
  }

  #text(text, name) {
    const p = document.createElement('p');
    p.className = 'warnings-hud__text hud-warning-font ui';
    p.dataset.warning = name;
    p.textContent = text;
    p.hidden = true;
    this.root.append(p);
    return p;
  }

  /** Each frame of the race: wrongWay (the detector's flag) and outOfBounds (the car in an
   * out-of-bounds box), for the player's car. */
  update(dt, { wrongWay = false, outOfBounds = false } = {}) {
    const a = this.alpha;
    a.wrongWay = clamp01(a.wrongWay + FADE_RATE * dt * (wrongWay && !outOfBounds ? 1 : -1));
    a.outOfBounds = clamp01(a.outOfBounds + FADE_RATE * dt * (outOfBounds ? 1 : -1));
    this.#draw();
  }

  /** Off at once (the finish: the post-game HUD has no warnings; a race left). */
  hide() {
    this.alpha.wrongWay = 0;
    this.alpha.outOfBounds = 0;
    this.#draw();
  }

  #draw() {
    for (const key of ['wrongWay', 'outOfBounds']) {
      const alpha = Math.round(this.alpha[key] * 1000) / 1000;
      if (alpha === this.shown[key]) continue;
      this.shown[key] = alpha;
      const element = this[key];
      element.hidden = alpha <= 0;             // the game draws no text at alpha 0
      element.style.opacity = String(alpha);
    }
    const off = this.alpha.wrongWay <= 0 && this.alpha.outOfBounds <= 0;
    if (this.root.hidden !== off) this.root.hidden = off;
  }
}

/** styles/warnings.css, linked here if the page doesn't link it. */
function ensureStyles() {
  if (typeof document === 'undefined') return;
  const href = new URL('../../styles/warnings.css', import.meta.url).href;
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}
