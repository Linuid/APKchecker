// The Audio screen, like the game's (its Screens/Audio): SFx Volume and Music Volume over the
// darkened title scene, and Defaults. The volume bars work as the game's sliders do (see
// controls.js) and change the volume straight away. Up and down move between SFx, Music and
// Defaults; Defaults puts both volumes back to 0.8.
import { Slider } from './controls.js';
import { MenuScreen } from './menu-screen.js';
import { DEFAULT_VOLUME, play, setVolume, volume } from './sound.js';
import { Transition } from './transition.js';

export class AudioScreen extends MenuScreen {
  constructor(element, input) {
    super(element, input);
    // the darkening fades in and out (the game's UI/BackgroundDarken); the rest just appears
    this.transitions.push(new Transition(element.querySelector('.screen-darken'), { type: 'Fade' }));
    const canUse = () => this.active && !this.busy;
    const sliders = ['effects', 'music'].map((kind) => new Slider(element.querySelector(`[data-volume="${kind}"]`), {
      get: () => volume(kind),
      set: (value) => setVolume(kind, value),
      canUse,
    }));
    const [effects, music] = sliders;
    this.add('effects', effects.element, { control: effects, nav: { down: 'music' } });
    this.add('music', music.element, { control: music, nav: { up: 'effects', down: 'defaults' } });
    this.add('defaults', element.querySelector('[data-action="defaults"]'), {
      nav: { up: 'music' },
      press: () => {
        play('select');
        setVolume('effects', DEFAULT_VOLUME);
        setVolume('music', DEFAULT_VOLUME);
        this.sync();
      },
    });
  }
}
