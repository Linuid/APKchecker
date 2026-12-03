// The Advanced Settings screen, like the game's (its Screens/Graphics_Advanced): check boxes in
// two columns, Scene Complexity and Shader Complexity switches, Shadow Detail bars and Defaults.
// The links between them are the game's: left and right cross between the columns where it
// allows, the switches and bars use left and right themselves, and Shadow Detail only works with
// High shaders (it is skipped otherwise). The first visit shows the game's warning.
//
// In this remake so far: Water Reflection, Water Normal Map, Hi-Res Water Mesh, V-Sync 60 Hz
// and Hi-Res Textures change the title scene; the others are kept for the races to come.
import * as gfx from './graphics.js';
import { CheckBox, Slider, SwitchBox } from './controls.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';

const WARNED = 'bbr.graphicsAdvancedWarningShown';        // the game's PersistentBoolean
const WARNING = {
  title: 'Alert!',
  text: 'Changing graphics settings may result in non-optimal performance, or even cause the game not to run '
    + 'on your device.\nIf you experience problems, please reset to Default settings.',
};
// each check box: its setting, and how the box's tick maps to the setting's value
const CHECKS = {
  lensWater: { key: 'lensWater' },
  radialBlur: { key: 'radialBlur' },
  colorCorrection: { key: 'colorCorrection' },
  reflection: { key: 'waterReflection' },
  normalMap: { key: 'waterNormalMap' },
  waterMesh: { key: 'waterDetail', on: (v) => v > 0.75, value: (on) => (on ? 1 : 0.5) },
  vsync: { key: 'flipInterval', on: (v) => v === 1, value: (on) => (on ? 1 : 2) },
  models: { key: 'lowModelLod', on: (v) => !v, value: (on) => !on },
  textures: { key: 'lowTextureLod', on: (v) => !v, value: (on) => !on },
};

export class AdvancedGraphicsScreen extends MenuScreen {
  constructor(element, input, messageBox) {
    super(element, input);
    this.messageBox = messageBox;
    const canUse = () => this.active && !this.busy;
    const part = (name) => element.querySelector(`[data-part="${name}"]`);
    const shadowOn = () => gfx.get('shaderLod') === 0;
    // the game's NavFromAbove / NavFromBelow / NavFromLeft: Shadow Detail when it works
    const below = () => (shadowOn() ? 'shadow' : 'defaults');
    const toShader = () => (shadowOn() ? 'shadow' : 'shader');

    const nav = {
      lensWater: { down: 'radialBlur', right: 'models' },
      radialBlur: { up: 'lensWater', down: 'colorCorrection', right: 'textures' },
      colorCorrection: { up: 'radialBlur', down: 'reflection', right: 'scene' },
      reflection: { up: 'colorCorrection', down: 'normalMap', right: 'shader' },
      normalMap: { up: 'reflection', down: 'waterMesh', right: 'shader' },
      waterMesh: { up: 'normalMap', down: 'vsync', right: toShader },
      vsync: { up: 'waterMesh', right: toShader },
      models: { left: 'lensWater', down: 'textures' },
      textures: { up: 'models', left: 'radialBlur', down: 'scene' },
    };
    for (const [name, { key, on = (v) => v, value = (v) => v }] of Object.entries(CHECKS)) {
      const box = new CheckBox(part(name), { get: () => on(gfx.get(key)), set: (checked) => gfx.set(key, value(checked)), canUse });
      this.add(name, box.element, { control: box, nav: nav[name] });
    }
    const scene = new SwitchBox(part('scene'), {
      get: () => gfx.get('sceneComplexity'), set: (v) => gfx.set('sceneComplexity', v),
      min: 0, max: 2, labels: ['Low', 'Medium', 'High', 'Ultra'], canUse,
    });
    this.add('scene', scene.element, { control: scene, nav: { up: 'textures', down: 'shader' } });
    const shader = new SwitchBox(part('shader'), {
      get: () => gfx.get('shaderLod'), set: (v) => gfx.set('shaderLod', v),
      min: 0, max: 2, labels: ['High', 'Medium', 'Low'], rightStep: -1, canUse,
    });
    this.add('shader', shader.element, { control: shader, nav: { up: 'scene', down: below } });
    this.shadow = new Slider(part('shadow'), {
      get: () => (gfx.get('shadowDetail') - 0.5) * 2, set: (v) => gfx.set('shadowDetail', 0.5 + v / 2),
      bar: { x: 20, y: 15, width: 30, height: 40, step: 31 }, width: 350, refresh: 1, canUse,
    });
    this.add('shadow', this.shadow.element, { control: this.shadow, nav: { up: 'shader', down: 'defaults' }, enabled: shadowOn });
    this.add('defaults', part('defaults'), {
      nav: { up: toShader },
      press: () => {
        play('select');
        gfx.restoreDefaults('advanced');
        this.sync();
      },
    });
    gfx.onChange((key) => {
      if (key === 'shaderLod') this.shadow.setEnabled(shadowOn());
    });
    this.shadow.setEnabled(shadowOn());
  }

  enter() {
    super.enter();
    let warned = false;
    try {
      warned = localStorage.getItem(WARNED) === 'true';
      localStorage.setItem(WARNED, 'true');
    } catch { /* storage is off: warn every time */ }
    if (!warned) this.messageBox.open(WARNING, () => this.select('lensWater'));
  }
}
