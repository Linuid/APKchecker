// The race's power-ups and driver abilities, run as the game runs them (powerups.json, made by
// 9_web_assets.py from the game's data; the rules read from its exe):
// - Crates (VuPowerUpEntity, 0x1400afee0): a trigger sphere on the track (2 m round, 2 m up) drawn
//   as the effect Powerup/Mystery. The first car to touch one takes it: the crate goes, its pop
//   sound plays for the player, and it comes back after its Respawn Delay (1 s), growing in from
//   nothing on a spring (Angular Frequency 2, Damping Ratio 0.25). The car gets a power-up if its
//   slot is empty and a second (MinPickupInterval) has passed since its last one; then the effect
//   Powerup/MysteryApply plays on it.
// - Which power-up (VuPowerUpManager 0x1401b69d0, 0x1401b6b60): among the groups the crate gives,
//   each group's variations are weighted (by a fixed weight or a curve over how many metres the
//   car is behind the leader); one variation is drawn by weight, which says how many charges; then
//   a power-up of its group: any of them for the player (this version owns them all), the group's
//   first (its default) for an AI.
// - The player's slot spins like a slot machine for a second first (MaxSlotMachineTime); the
//   Power-Up button stops it early, then uses one charge a press (0x14005ee20). A car that is
//   finished, or knocked about by an effect, can't use one.
// - The ability (the driver's tick 0x14003e620, the human driver 0x140043b00): it charges while the
//   car races, over the driver's Charge Time (the Drivers sheet, seconds); once full, Use Ability
//   applies the CarEffectDB effect named after the driver. Once a race: it doesn't charge again.
import { compose } from './space.js';

let data = null;

/** assets/powerups.json, once. */
export function loadPowerUps() {
  data ??= fetch('assets/powerups.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`powerups.json: ${r.status}`))));
  return data;
}

const SLOTS = 1;                  // a race has one slot (HUD_Buttons' PowerUpSlot01)

/** One car's power-up slot, counters and ability. */
export class CarPowerUps {
  constructor(rules, driverId, human) {
    this.rules = rules;
    this.human = human;
    this.slots = Array.from({ length: SLOTS }, () => ({ name: null, seq: 0, charges: 0, spinning: false, spinTime: 0 }));
    this.sinceLast = rules.minPickupInterval;     // may take one straight away
    this.seq = 1;                                  // numbers each power-up got (the HUD tells them apart)
    this.used = 0;
    this.ability = { name: driverId, charge: 0, used: false, chargeTime: rules.drivers[driverId]?.chargeTime ?? Infinity };
  }

  get slot() { return this.slots[0]; }

  /** A crate's award (0x14005f210): fills the first empty slot with a power-up of one of `groups`.
   * behind: metres behind the leader. False when every slot is full. */
  award(groups, behind) {
    const slot = this.slots.find((s) => s.charges === 0 && !s.spinning);
    if (!slot) return false;
    const pick = this.#draw(groups, behind);
    if (pick) {
      slot.name = pick.name;
      slot.charges = pick.charges;
      slot.seq = this.seq++;
      slot.spinning = this.human;               // only the player's slot spins
      slot.spinTime = 0;
      this.sinceLast = 0;
    }
    return true;
  }

  /** VuPowerUpManager's draw: a variation by weight across the groups, then a power-up of it. */
  #draw(groups, behind) {
    const choices = [];
    let total = 0;
    for (const group of this.rules.groups) {
      if (!groups.includes(group.name)) continue;
      for (const v of group.variations) {
        const w = weight(v, behind);
        choices.push([group, v, w]);
        total += w;
      }
    }
    let r = Math.random() * total;
    for (const [group, v, w] of choices) {
      if (r <= w) {
        // the player picks among the group's power-ups they own (all of them here), an AI takes
        // the group's first (0x1401b6b60)
        const names = group.powerUps;
        const name = this.human ? names[Math.floor(Math.random() * names.length)] : names[0];
        return { name, charges: v.charges };
      }
      r -= w;
    }
    return null;
  }

  /** Each frame (0x14005ee20): the slot machine turns; a press stops it, or uses a charge.
   * Returns the name of the effect to apply, or null. */
  tick(dt, press, canUse) {
    for (const slot of this.slots) {
      if (!slot.spinning) continue;
      slot.spinTime += dt;
      if (slot.spinTime >= this.rules.slotMachine.time) slot.spinning = false;
    }
    let effect = null;
    const slot = this.slot;
    if (press && canUse) {
      if (slot.spinning) slot.spinning = false;
      else if (slot.charges > 0) {
        effect = slot.name;
        slot.charges -= 1;
        if (slot.charges === 0) {
          slot.name = null;
          slot.seq = 0;
        }
        this.used += 1;
      }
    }
    this.sinceLast += dt;
    return effect;
  }

  /** The ability charging (while racing and not knocked about), then used by a press: returns
   * the effect to apply (the driver's own), or null. */
  tickAbility(dt, press, canCharge, canUse) {
    const a = this.ability;
    if (canCharge && !a.used) a.charge = Math.min(1, a.charge + dt / a.chargeTime);
    if (press && canUse && !a.used && a.charge >= 1) {
      a.charge = 0;
      a.used = true;
      return a.name;
    }
    return null;
  }

  /** Whether a crate now would give this car anything. */
  get canTake() {
    return this.sinceLast >= this.rules.minPickupInterval && this.slots.some((s) => s.charges === 0 && !s.spinning);
  }
}

/** A variation's weight (0x1401b6d10): its fixed weight, or its curve at `behind`, straight
 * between the points and flat past the ends. */
export function weight(variation, behind) {
  if (variation.weight !== undefined) return variation.weight;
  const c = variation.curve;
  if (behind <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (behind < c[i][0]) {
      const t = (behind - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
      return (1 - t) * c[i - 1][1] + t * c[i][1];
    }
  }
  return c[c.length - 1][1];
}

/** The track's crates. */
export class Crates {
  /** list: tracks/<id>.json crates; effects: the race's particle effects (or null). */
  constructor(list, effects) {
    this.effects = effects;
    this.crates = list.map((c) => ({
      ...c,
      active: false,
      timer: 0,
      spring: { value: 1, velocity: 0 },
      popping: false,
      fx: null,
    }));
    for (const crate of this.crates) this.#appear(crate, false);
  }

  /** Each frame: crates coming back, and the cars that touch one (touch(crate, racer)). */
  update(dt, racers, touch) {
    for (const crate of this.crates) {
      if (!crate.active) {
        crate.timer -= dt;
        if (crate.timer <= 0) this.#appear(crate, true);
        continue;
      }
      const racer = racers.find((r) => touches(r.physics, crate));
      if (racer) {
        touch(crate, racer);
        crate.active = false;
        crate.timer = crate.respawnDelay;
        crate.fx?.stop(false);               // at once: its particles never die by themselves
        crate.fx = null;
        continue;
      }
      if (crate.popping) {
        dampedSpring(crate.spring, 1, dt, crate.angularFrequency, crate.dampingRatio);
        if (Math.abs(crate.spring.value - 1) < 0.01 && Math.abs(crate.spring.velocity) < 0.01) {
          crate.popping = false;
          crate.spring.value = 1;
          crate.spring.velocity = 0;
        }
      }
      crate.fx?.setScale(crate.spring.value);
    }
  }

  /** Online: crate i was taken in another browser: gone here too, back after its delay. */
  take(i) {
    const crate = this.crates[i];
    if (!crate?.active) return null;
    crate.active = false;
    crate.timer = crate.respawnDelay;
    crate.fx?.stop(false);
    crate.fx = null;
    return crate;
  }

  /** The crate on the track (0x1400b1020): its effect starts, growing in from nothing when it
   * comes back. */
  #appear(crate, pop) {
    crate.active = true;
    crate.popping = pop;
    crate.spring.value = pop ? 0 : 1;
    crate.spring.velocity = 0;
    const yaw = crate.yaw ?? 0;                 // about Z
    const matrix = compose(crate.position, [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)]);
    crate.fx = this.effects?.start(crate.staticPfx, { matrix }) ?? null;
    crate.fx?.setScale(crate.spring.value);
  }

  dispose() {
    for (const crate of this.crates) crate.fx?.stop(false);
  }
}

/** Whether a car's body (its collision box) reaches into a crate's sphere. */
export function touches(car, crate) {
  const c = crate.centre;
  const d = [c[0] - car.P[0], c[1] - car.P[1], c[2] - car.P[2]];
  const R = car.R;
  let outside = 0;
  for (let i = 0; i < 3; i++) {
    const local = R[i] * d[0] + R[3 + i] * d[1] + R[6 + i] * d[2];      // along the car's axis i
    const half = car.halfExtents[i];
    const over = Math.abs(local) - half;
    if (over > 0) outside += over * over;
  }
  return outside <= crate.radius * crate.radius;
}

/** VuMathUtil's damped spring (0x14024f2e0): moves `state` { value, velocity } towards `target`
 * over dt as a damped oscillator of angular frequency `omega` and damping ratio `zeta`. */
export function dampedSpring(state, target, dt, omega, zeta) {
  if (omega < 0.0001) return;
  zeta = Math.max(zeta, 0);
  const x = state.value - target;
  const v = state.velocity;
  if (zeta > 1.0001) {                          // overdamped
    const za = Math.sqrt(zeta * zeta - 1) * omega;
    const z1 = -omega * zeta - za;
    const z2 = za - omega * zeta;
    const e1 = Math.exp(z1 * dt);
    const e2 = Math.exp(z2 * dt);
    const c1 = (v - z2 * x) / (za * -2);
    state.value = c1 * e1 + target + (x - c1) * e2;
    state.velocity = (x - c1) * z2 * e2 + c1 * z1 * e1;
  } else if (zeta > 0.9999) {                   // critically damped
    const e = Math.exp(-omega * dt);
    const b = x * omega + v;
    const next = (b * dt + x) * e;
    state.value = next + target;
    state.velocity = b * e - next * omega;
  } else {                                      // underdamped
    const wz = omega * zeta;
    const wd = Math.sqrt(1 - zeta * zeta) * omega;
    const e = Math.exp(-wz * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    const b = (wz * x + v) / wd;
    state.value = (b * sin + cos * x) * e + target;
    state.velocity = -e * ((b * wz + wd * x) * sin + (wz * x - b * wd) * cos);
  }
}
