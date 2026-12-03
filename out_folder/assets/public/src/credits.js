// The Credits screen, like the game's (its Screens/Credits):
// - The camera glides up to the sky (FrontEndCameraCredits, over 2 s), and back down to the
//   title view over 1 s once the screen has gone.
// - The credits: this remake's logo and "Remake by Someless Tricks", held still in the middle of
//   the screen (the game rolls its credits up the screen; these stay put).
// - Fireworks: a second after the screen opens, then every 1.5 to 3 s, one of six launch areas
//   sets off one of its three fireworks with the firework sound. Clicking or touching an area
//   (300 x 250 units, three along the top and three along the bottom) sets one off there too.
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';

const CAMERA_IN = 2;              // the screen sets the camera transition time to 2 s, then 1 s
const CAMERA_OUT = 1;             // when it goes and the camera returns to the title view

export class CreditsScreen extends MenuScreen {
  constructor(element, input, background) {
    super(element, input);
    this.background = background;
    this.areas = element.querySelector('.credits__areas');
    this.nextShow = Infinity;     // seconds to the next firework
    this.frame = 0;
  }

  enter() {
    super.enter();
    this.#addAreas();
    this.background.moveCamera('credits', CAMERA_IN);
    const show = this.background.fireworks?.credits;
    this.nextShow = show ? wait(show.firstDelay) : Infinity;
    cancelAnimationFrame(this.frame);
    let last = performance.now();
    const tick = (now) => {
      this.#fireworksOn(Math.min((now - last) / 1000, 0.1));
      last = now;
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Back springs away, then the screen is gone: its fireworks with it, and the camera heads
   * back to the title view. */
  async close() {
    await super.close();
    cancelAnimationFrame(this.frame);
    this.background.fireworks?.clear();
    this.background.moveCamera('title', CAMERA_OUT);
  }

  /** The launch areas, from the game's screen (once the fireworks have loaded). */
  #addAreas() {
    const show = this.background.fireworks?.credits;
    if (!show || this.areas.children.length) return;
    for (const region of show.regions) {
      const area = document.createElement('div');
      area.className = 'credits__area';
      const [tx, ty, tw, th] = region.rect;
      area.style.cssText = `--x: ${region.x + tx}; --y: ${region.y + ty}; --w: ${tw}; --h: ${th}`;
      area.classList.add(`credits__area--${region.anchor[0]}`);
      area.addEventListener('pointerdown', (e) => {
        if (this.active && e.button === 0) this.#launch(region);
      });
      this.areas.append(area);
    }
  }

  #fireworksOn(dt) {
    const show = this.background.fireworks?.credits;
    if (!show) return;
    this.nextShow -= dt;
    if (this.nextShow > 0) return;
    const pick = show.auto[weighted(show.auto)];
    this.#launch(show.regions.find((r) => r.name === pick.region));
    this.nextShow = wait(show.delay);
  }

  /** One of the area's fireworks, with the sound. */
  #launch(region) {
    const i = weighted(region.fireworks);
    const { effect, position } = region.fireworks[i];
    this.background.fireworks.start(`${region.name}/${i}`, effect, position);
    play('firework');
  }
}

/** A VuDelayEntity's wait: [Delay, Random Window] -> Delay plus up to Random Window seconds. */
function wait([delay, window]) {
  return delay + Math.random() * window;
}

/** A VuRandomTriggerEntity's choice: an index, by the entries' weights. */
function weighted(entries) {
  let r = Math.random() * entries.reduce((sum, e) => sum + e.weight, 0);
  const i = entries.findIndex((e) => (r -= e.weight) < 0);
  return i < 0 ? entries.length - 1 : i;
}
