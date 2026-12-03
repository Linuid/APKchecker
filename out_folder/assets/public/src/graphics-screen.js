// The Graphics screen, like the game's (its Screens/Graphics): the Resolution bars between
// "Smoother Framerate" and "Higher Resolution", then Advanced Settings, Safe Zone and Defaults.
// Resolution is the game's display scale: the 3D picture is drawn at 50% (no bars) to 100% (ten
// bars) of the screen's resolution, and, as in the game, a change applies a second later.
// Defaults puts Resolution back to full; the other settings have their own Defaults.
//
// Not in the game: the graphics card drawing the game, as the browser names it, with a help
// button that says how to change it; and in the game's own window (start.bat) on a computer with
// two graphics cards, "High Performance GPU", which reopens the window on the faster card (see
// server.js) instead. In the Windows app (BBR WINDOWS) on a computer with two or more graphics
// cards, a GPU switch: Automatic (Windows decides) or one of the cards by name; the app restarts
// on the new choice (windows-app.js).
import * as gfx from './graphics.js';
import { CheckBox, Slider, SwitchBox } from './controls.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { setGpu } from './windows-app.js';

const GPU_RESTART_DELAY = 1500;   // ms after the last change: room to step past a card to the next
/** A card's name, short enough for the switch: "NVIDIA RTX A500 Laptop GPU" -> "NVIDIA RTX A500". */
const shortGpuName = (name) => name.replace(/\((R|TM)\)/gi, '').replace(/\b(Laptop GPU|Graphics|GPU)\b/g, '')
  .replace(/\s+/g, ' ').trim() || name;

// How to change the graphics card a browser uses: a web page can't choose it itself.
const GPU_HELP = {
  windows: 'Open Windows Settings > System > Display > Graphics. Pick your browser, set it to '
    + 'High performance, then restart the browser.',
  mac: 'On a Mac with two graphics cards, turn off Automatic graphics switching in System Settings '
    + '> Battery > Options, then restart the browser.',
  other: "In your system's graphics settings, set your browser to use the high performance "
    + 'graphics card, then restart the browser.',
};

export class GraphicsScreen extends MenuScreen {
  /** messageBox: for the GPU help; toast: shows a short note. */
  constructor(element, input, messageBox, toast = () => {}) {
    super(element, input);
    this.onAdvanced = null;
    this.onSafeZone = null;
    this.messageBox = messageBox;
    this.toast = toast;
    const $ = (selector) => element.querySelector(selector);
    const canUse = () => this.active && !this.busy;

    const resolution = new Slider($('[data-setting="displayScale"]'), {
      get: () => (gfx.get('displayScale') - 0.5) * 2,      // the game's slider: scale = 0.5 + value / 2
      set: (value) => gfx.set('displayScale', 0.5 + value / 2),
      refresh: 1,
      canUse,
    });
    this.add('resolution', resolution.element, { control: resolution, nav: { down: 'advanced' } });
    this.add('advanced', $('[data-action="advanced"]'), {
      nav: { up: 'resolution', down: 'safeZone' },
      press: () => this.open(this.onAdvanced),
    });
    this.add('safeZone', $('[data-action="safe-zone"]'), {
      nav: { up: 'advanced', down: 'defaults' },
      press: () => this.open(this.onSafeZone),
    });
    this.add('defaults', $('[data-action="defaults"]'), {
      nav: { up: 'safeZone', left: () => ['gpu', 'gpuChoice', 'gpuHelp'].find((name) => this.items.has(name)) },
      press: () => {
        play('select');
        gfx.restoreDefaults('graphics');
        this.sync();
      },
    });
  }

  /** Names the graphics card drawing the game (bottom left), with the help button. */
  showGpu(name) {
    if (!name || this.items.has('gpu')) return;
    const note = this.element.querySelector('[data-part="gpu-note"]');
    const help = this.element.querySelector('[data-action="gpu-help"]');
    note.querySelector('.gpu-name').textContent = name;
    note.hidden = help.hidden = false;
    const system = /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac/i.test(navigator.userAgent) ? 'mac' : 'other';
    this.add('gpuHelp', help, {
      nav: { right: 'defaults', up: 'safeZone' },
      press: () => {
        play('select');
        this.messageBox.open({ title: 'Change GPU', text: GPU_HELP[system] });
      },
    });
  }

  /** In the game's own window on a computer with two graphics cards: the "High Performance
   * GPU" box. launcher: the local server's { gpu, gpus }; inUse: the card drawing the game now. */
  addGpu(launcher, inUse) {
    this.element.querySelector('[data-part="gpu-note"]').hidden = true;     // the box says it
    this.element.querySelector('[data-action="gpu-help"]').hidden = true;   // and does it
    this.items.delete('gpuHelp');
    const box = this.element.querySelector('[data-setting="gpu"]');
    box.querySelector('.checkbox__note').textContent = `Now: ${inUse}`;
    box.hidden = false;
    const checkbox = new CheckBox(box, {
      get: () => launcher.gpu === 'high',
      set: (on) => {
        launcher.gpu = on ? 'high' : 'default';
        this.toast(on ? 'Reopening on the high performance graphics card' : 'Reopening on the power saving graphics card');
        fetch('/launcher', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gpu: launcher.gpu }),
        }).catch(() => this.toast('The game window could not be reopened'));
      },
      canUse: () => this.active && !this.busy,
    });
    this.add('gpu', box, { control: checkbox, nav: { right: 'defaults', up: 'safeZone' } });
    checkbox.sync();
  }

  /** In the Windows app: the GPU switch when the computer has two or more graphics cards (with one,
   * just its name). info: the app's { choice, started, adapters } (windows-app.js gpuInfo); inUse:
   * the card drawing the game now. A change is kept and the app restarts on it 1.5 s later. */
  addGpuChoice(info, inUse) {
    this.element.querySelector('[data-action="gpu-help"]').hidden = true;   // the app does it itself
    this.items.delete('gpuHelp');
    if (info.adapters.length < 2) return;
    this.element.querySelector('[data-part="gpu-note"]').hidden = true;     // the switch's note says it
    const $ = (selector) => this.element.querySelector(selector);
    const box = $('[data-setting="gpuChoice"]');
    const value = box.querySelector('.switch__value');
    const choices = [{ key: 'auto', label: 'Automatic' },
      ...info.adapters.map((adapter) => ({ key: adapter.key, label: shortGpuName(adapter.name) }))];
    let index = Math.max(0, choices.findIndex((choice) => choice.key === info.choice));
    let timer = 0;
    $('[data-part="gpu-now"] .gpu-name').textContent = inUse;
    box.hidden = $('[data-part="gpu-title"]').hidden = $('[data-part="gpu-now"]').hidden = false;
    const control = new SwitchBox(box, {
      get: () => index,
      set: (i) => {
        index = i;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const choice = choices[index];
          if (choice.key !== info.started) {
            this.toast(choice.key === 'auto' ? 'Restarting on the GPU Windows picks' : `Restarting on ${choice.label}`);
          }
          setGpu(choice.key).catch(() => this.toast('The GPU could not be changed'));
        }, GPU_RESTART_DELAY);
      },
      min: 0,
      max: choices.length - 1,
      labels: choices.map((choice) => choice.label),
      canUse: () => this.active && !this.busy,
    });
    // a long name shrinks to fit between the arrows (160 of the frame's 300 units)
    const sync = control.sync.bind(control);
    control.sync = () => {
      sync();
      value.style.fontSize = '';
      const unit = box.clientWidth / 300;
      const fit = unit ? (160 * unit) / value.scrollWidth : 1;
      if (fit < 1) value.style.fontSize = `calc(var(--g) * ${(40 * fit).toFixed(2)})`;
    };
    this.add('gpuChoice', box, { control, nav: { up: 'defaults' } });
    control.sync();
  }
}
