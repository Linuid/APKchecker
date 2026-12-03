// The car select, like the game's (Screens/QuickRace_CarSelect with its UI/CarDriver_Config
// template): the car turns in a blue panel (car-view.js), left and right go through the cars
// (the panel's arrows, a swipe across the panel, the arrow keys or the pad) and Select picks one.
// Then the same for the driver, who sits in the car, and, like the game's split screen car select
// ("Choose your car, character, and color"), for the paint: the game's named paints, the car's own
// first. Each step shows its choice's name at the top of the panel (font Lounge_Name, fading in and
// out) and its hint in the footer (springing up from below). Back goes to the step before, or from
// the cars back to the tracks.
// After the paint comes the game's "ready to go": the screen stops taking input, UI/Play plays,
// a second later (its VuDelayEntity) UI/StartRace, and the race starts (onReady).
// Everything picked is kept for next time (choices.js), the paint for each car.
// Online (enter's `online`), it is the lobby's Choose Car: it starts from the player's car,
// driver and paint in the room (any driver: players may race as the same one); after the paint
// the choice goes back to the lobby (online.onChoose) instead of starting a race, and Back from
// the cars returns there too.
import { loadChoices, saveChoices } from './choices.js';
import { pressable } from './game-button.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const STEPS = ['car', 'driver', 'paint'];
const READY_DELAY = 1000;           // the game's Delay01 (VuDelayEntity's default 1 s)
const SWIPE = 60;                   // layout units a swipe has to travel
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CarSelectScreen extends MenuScreen {
  /** garage: ui/garage.json; view: the CarView drawing the car. */
  constructor(element, input, background, garage, view) {
    super(element, input);
    this.background = background;
    this.garage = garage;
    this.view = view;
    this.onReady = null;
    this.online = null;             // the online mode's { choice, onChoose, onBack }
    this.step = 'car';
    this.track = null;
    const $ = (selector) => element.querySelector(selector);
    const left = $('[data-action="prev"]');
    const right = $('[data-action="next"]');
    const select = $('[data-action="select"]');
    // the template's transitions: arrows and Select Boing in, the footer bar and the engine
    // class badge spring up from below
    this.transitions.push(
      new Transition(left, { type: 'Boing', frequency: 2.5 }),
      new Transition(right, { type: 'Boing', frequency: 3 }),
      new Transition(select, { type: 'Boing', frequency: 3 }),
      new Transition($('.footer--bar'), { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }),
      new Transition($('.stage-badge'), { type: 'OffsetBounce', frequency: 3, offset: [0, 200] }),
    );
    // each step's name (Fade) and hint (OffsetBounce), in and out with its step
    this.titles = {};
    this.hints = {};
    for (const step of STEPS) {
      const title = $(`.car-select__title[data-step="${step}"]`);
      const hint = $(`.footer[data-step="${step}"]`);
      hint.querySelector('.footer-text').textContent = garage.footers[step];
      this.titles[step] = { element: title, transition: new Transition(title, { type: 'Fade', frequency: 3 }) };
      this.hints[step] = new Transition(hint, { type: 'OffsetBounce', frequency: 3, offset: [0, 200] });
    }
    this.add('select', select, { press: () => this.#select() });
    pressable(left, () => this.#arrow(-1), () => this.ready());
    pressable(right, () => this.#arrow(1), () => this.ready());
    this.#swipes($('.car-panel'));

    const saved = loadChoices();
    this.carIndex = Math.max(0, garage.cars.findIndex((c) => c.id === saved.car));
    const driver = garage.drivers.findIndex((d) => d.id === saved.driver);
    this.driverIndex = driver >= 0 ? driver : 0;           // the game's first driver: Rez
    this.paintIndex = 0;
  }

  /** Opens on the cars, for this track (a quick_race.json track). Online, `online` instead:
   * { choice: the player's { car, driver, paint } ids in the room (where it starts),
   * onChoose({ car, driver, paint }) after the paint, onBack() from the cars }. */
  enter(track, online = null) {
    if (track) this.track = track;
    this.online = online;
    if (online) {
      const { car, driver } = online.choice ?? {};
      this.carIndex = Math.max(0, this.garage.cars.findIndex((c) => c.id === car));
      this.driverIndex = Math.max(0, this.garage.drivers.findIndex((d) => d.id === driver));
    }
    this.step = 'car';
    this.view.showDriverSeat(false, true);
    this.view.start();
    this.#showCar();
    this.view.showDriver(this.garage.drivers[this.driverIndex]);
    super.enter();
    for (const step of STEPS) {
      this.titles[step].transition.set(false);
      this.hints[step].set(false);
    }
    this.#stepIn('car');
    // the other models follow in the background: the neighbours first
    const cars = this.garage.cars;
    const order = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((d) => cars[(this.carIndex + d + cars.length) % cars.length]);
    this.view.preload([this.garage.drivers[this.driverIndex].file, ...order.map((c) => c.file), ...this.garage.drivers.map((d) => d.file)]);
  }

  async close() {
    const step = this.step;
    await Promise.all([super.close(), this.titles[step].transition.out(), this.hints[step].out()]);
    this.view.stop();
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (command === 'left' || command === 'right') {
      if (this.ready()) this.#change(command === 'left' ? -1 : 1);
      return;
    }
    if (command === 'back') {
      if (this.step !== 'car') {
        if (this.ready()) this.#back();
        return;
      }
    }
    super.command(command);
  }

  /** Back from the cars: to the tracks, or, online, to the lobby. */
  async leave(sound = 'back') {
    const online = this.online;
    if (!online) return super.leave(sound);
    if (!this.active || this.busy) return;
    play(sound);
    await this.close();
    this.online = null;
    online.onBack?.();
  }

  // ---- the steps ------------------------------------------------------------------------

  #select() {
    play('select');
    const next = STEPS[STEPS.indexOf(this.step) + 1];
    this.#save();
    if (next) this.#goTo(next);
    else if (this.online) this.#chosen();
    else this.#readyToGo();
  }

  #back() {
    play('back');
    if (this.step === 'paint') this.view.showPaint(this.#paintFor(this.garage.cars[this.carIndex]));   // not picked: as it was
    this.#goTo(STEPS[STEPS.indexOf(this.step) - 1]);
  }

  #goTo(step) {
    this.#stepOut(this.step);
    this.step = step;
    this.view.showDriverSeat(step !== 'car');
    if (step === 'paint') this.#startPaints();
    this.#stepIn(step);
  }

  #stepIn(step) {
    this.#name(step);
    this.titles[step].transition.in();
    this.hints[step].in();
  }

  #stepOut(step) {
    this.titles[step].transition.out();
    this.hints[step].out();
  }

  /** The game's ready to go: no more input, UI/Play, a second, UI/StartRace, the race. */
  async #readyToGo() {
    this.busy = true;
    play('play');
    await wait(READY_DELAY);
    play('start_race');
    this.onReady?.({
      track: this.track,
      car: this.garage.cars[this.carIndex],
      driver: this.garage.drivers[this.driverIndex],
      paint: this.#paints()[this.paintIndex],
    });
  }

  /** Online: the car, driver and paint go back to the lobby (which sends them to the room). */
  async #chosen() {
    const online = this.online;
    const choice = {
      car: this.garage.cars[this.carIndex].id,
      driver: this.garage.drivers[this.driverIndex].id,
      paint: this.#paints()[this.paintIndex].id,
    };
    await this.close();
    this.online = null;
    online.onChoose?.(choice);
  }

  /** After the race: straight back to where it was left, without the way in. */
  hide() {
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.online = null;
    this.element.classList.add('is-inactive');
    this.view.stop();
  }

  // ---- choosing -------------------------------------------------------------------------

  #arrow(direction) {
    if (this.ready()) this.#change(direction);
  }

  /** The next (1) or previous (-1) car, driver or paint, going round. */
  #change(direction) {
    play('navigate');
    const wrap = (i, n) => (i + direction + n) % n;
    if (this.step === 'car') {
      this.carIndex = wrap(this.carIndex, this.garage.cars.length);
      this.#showCar();
    } else if (this.step === 'driver') {
      this.driverIndex = wrap(this.driverIndex, this.garage.drivers.length);
      this.view.showDriver(this.garage.drivers[this.driverIndex]);
    } else {
      this.paintIndex = wrap(this.paintIndex, this.#paints().length);
      this.view.showPaint(this.#paints()[this.paintIndex]);
    }
    this.#name(this.step);
  }

  #showCar() {
    const car = this.garage.cars[this.carIndex];
    this.view.showCar(car);
    this.view.showPaint(this.#paintFor(car));
  }

  /** The paints on offer for the car: its own, then the game's named paints. */
  #paints() {
    const own = this.garage.cars[this.carIndex].paint;
    return [own, ...this.garage.paints.filter((p) => p.id !== own.id)];
  }

  /** The paint last picked for this car (online: the room's, for the player's car there), or its own. */
  #paintFor(car) {
    const room = this.online?.choice;
    const id = room?.car === car.id ? room.paint : loadChoices().paints?.[car.id];
    return [car.paint, ...this.garage.paints].find((p) => p.id === id) ?? car.paint;
  }

  #startPaints() {
    const paints = this.#paints();
    this.paintIndex = Math.max(0, paints.findIndex((p) => p.id === this.#paintFor(this.garage.cars[this.carIndex]).id));
    this.view.showPaint(paints[this.paintIndex]);
  }

  #name(step) {
    const names = {
      car: () => this.garage.cars[this.carIndex].name,
      driver: () => this.garage.drivers[this.driverIndex].name,
      paint: () => this.#paints()[this.paintIndex].name,
    };
    this.titles[step].element.textContent = names[step]();
  }

  #save() {
    const car = this.garage.cars[this.carIndex];
    const choices = { car: car.id, driver: this.garage.drivers[this.driverIndex].id };
    if (this.step === 'paint') {
      choices.paints = { ...loadChoices().paints, [car.id]: this.#paints()[this.paintIndex].id };
    }
    saveChoices(choices);
  }

  /** A swipe across the panel: to the right for the next, to the left for the one before (the
   * game's VuUITouchSwipeEntity: Right -> NextItem, Left -> PrevItem). */
  #swipes(panel) {
    let start = null;
    panel.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && this.ready()) start = { x: e.clientX, id: e.pointerId };
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const unit = panel.getBoundingClientRect().width / 880;      // the panel is 880 units wide
      const moved = (e.clientX - start.x) / unit;
      start = null;
      if (Math.abs(moved) >= SWIPE && this.ready()) this.#change(moved > 0 ? 1 : -1);
    };
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', () => { start = null; });
  }
}
