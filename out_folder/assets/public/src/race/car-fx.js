// What a car's engine does besides driving, as the game runs it every frame for every car, the AI's
// too (the exe's VuCarEngine 0x14005aea0 and the car's pfx controller 0x14005cc60):
// - EngineState: the engine sound's two FMOD parameters, rpm and load, and the backfire flag.
//   The sound's rpm follows the engine's (physics/car.js rpm) at 2 x (Max RPM - Min RPM) a
//   second, its load follows the engine's throttle (car.throttle: the throttle on the ground, half
//   of it in the air) at 2 a second. After an upshift the load drops to 0 until the sound's rpm has
//   come down to the new gear's. The backfire flag goes up after an upshift, or when the load is
//   under 0.1 while the rpm falls (lifting off, braking, the throttle let go in the air), and
//   down once the load is over 0.1 again. On the grid (car.revving, the countdown) the engine
//   revs by itself: the flag goes up at the top of each rev and down as the next one starts.
// - CarFx: the car's BackFire flames (CarDB Pfx BackFire, per model: the flames sit on its
//   exhausts), on while the flag has been up for less than BackFireMaxDuration (0.5 s), and all
//   the time while the car is boosting (its boost counter: Boost, Super, a start boost...). The
//   game swaps in BackFireBlue only for a car given a TuneUp before the race (0x140025d10).
import { attachment } from './space.js';

const RPM_RATE = 2;           // the sound's rpm: 2 x (Max RPM - Min RPM) a second (0x14005aea0)
const LOAD_RATE = 2;          // its load: 2 a second
const BACKFIRE_LOAD = 0.1;    // backfire: load under this with the rpm falling; over it ends it

export class EngineState {
  /** car: the racer's CarPhysics (rpm, gear, throttle, revving, spec.engine). */
  constructor(car) {
    this.car = car;
    this.rpm = 0;               // the sound's rpm (the engine's +0x7c; 0 at first, as the game's)
    this.load = 0;              // the sound's load (+0x80)
    this.shifting = false;      // after an upshift, until the sound's rpm is down to the engine's (+0x84)
    this.backfire = false;      // the backfire flag (+0x85)
    this.gear = car.gear;       // the gear last frame (+0x78)
    this.throttle = car.throttle;
  }

  /** Once a frame, after the car's tick (its engine has set rpm, gear and throttle). */
  update(dt) {
    const car = this.car;
    const e = car.spec.engine;
    const rpm = car.rpm;
    let load = car.throttle;
    if (car.revving) {
      // the grid's revs (0x14005b080) set the flag themselves: up at the top of a rev (the
      // throttle drops to 0 there), down as the next rev starts (the throttle goes to 1)
      if (this.throttle >= 0.5 && load < 0.5) this.backfire = true;
      else if (this.throttle < 0.5 && load >= 0.5) this.backfire = false;
    }
    this.throttle = load;
    if (car.gear > this.gear) this.shifting = true;
    this.gear = car.gear;
    if (this.shifting) {
      load = 0;
      if (this.rpm <= rpm) this.shifting = false;
    }
    if (!this.backfire) this.backfire = this.shifting || (load < BACKFIRE_LOAD && rpm < this.rpm);
    else if (load > BACKFIRE_LOAD) this.backfire = false;
    this.rpm = toward(this.rpm, rpm, RPM_RATE * (e.maxRPM - e.minRPM) * dt);
    this.load = toward(this.load, load, LOAD_RATE * dt);
  }
}

export class CarFx {
  /** names: { backFire, backFireMaxDuration } (car-audio.json's car and rules, or powerups.json's
   * carPfx); engine: the car's EngineState. */
  constructor(race, racer, engine, { backFire, backFireMaxDuration = 0.5 } = {}) {
    this.race = race;
    this.racer = racer;
    this.engine = engine;
    this.name = backFire ?? null;
    this.maxDuration = backFireMaxDuration;
    this.time = 0;              // how long the flag has been up (+0x1b4)
    this.flames = null;         // the running effect (the game's +0x1b0 on)
  }

  /** Once a frame, after the EngineState. */
  update(dt) {
    this.time = this.engine.backfire ? this.time + dt : 0;
    const on = this.engine.backfire && this.time < this.maxDuration;
    const boosting = (this.racer.physics.boost?.count ?? 0) > 0;
    if (!this.flames) {
      if ((on || boosting) && this.name && this.race.pfx) {
        this.flames = this.race.pfx.start(this.name, { follow: attachment(this.racer, {}) });
      }
    } else if (!on && !boosting) {
      this.flames.stop(true);                    // no new flames, the last ones live out
      this.flames = null;
    }
  }

  get burning() {
    return this.flames !== null;
  }

  dispose() {
    this.flames?.stop(false);
    this.flames = null;
  }
}

function toward(value, target, step) {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}
