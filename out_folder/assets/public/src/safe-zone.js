// The Safe Zone screen, like the game's (its Screens/SafeZone), for TVs that cut off the edges
// of the picture: orange marks in the corners of the menus' area, and bars that shrink that area
// towards the middle, from the whole screen (ten bars) to 90% of it (none), live. The game draws
// its menus inside that area everywhere (Gfx/SafeZone). Confirm (A, Enter or a click on the
// prompt) accepts with UI/Select; unlike the game, B and Esc do too.
import * as gfx from './graphics.js';
import { Slider } from './controls.js';
import { MenuScreen } from './menu-screen.js';

export class SafeZoneScreen extends MenuScreen {
  constructor(element, input) {
    super(element, input);
    const slider = new Slider(element.querySelector('.slider'), {
      get: () => (gfx.get('safeZone') - 0.9) * 10,         // the game's slider: area = 0.9 + value / 10
      set: (value) => gfx.set('safeZone', Math.round(90 + value * 10) / 100),
      canUse: () => this.active && !this.busy,
    });
    this.add('slider', slider.element, { control: slider });
    element.querySelector('.safe-zone__accept').addEventListener('click', () => this.accept());
  }

  command(command) {
    if (command === 'confirm' || command === 'back') this.accept();
    else super.command(command);
  }

  accept() {
    this.leave('select');
  }
}
