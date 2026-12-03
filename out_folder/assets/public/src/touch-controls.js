// The race's touch HUD, as the game's mobile versions have it (UI/HUD_Buttons in every race HUD;
// VuHUDOnScreenControlEntity 0x1401151e0, its axes and buttons 0x140116a00 / 0x140116800, the
// pause button VuHUDPauseButtonEntity):
// - Each control is a touch rectangle in the 1080 x 720 layout, anchored to the screen's sides as
//   the game anchors (0x1402cfe40: left / right move by Ratio x the spare room on that side;
//   top-bottom stretches over it). Every frame a control is down while any finger is inside it
//   (multitouch: each finger counts); an axis then pushes its direction, a button is held.
// - Which controls work depends on the Controls setting TouchMethod (each control's "Enable for
//   Tilt / TouchA / TouchB"; GamePad and Keyboard off):
//   Tilt:    brake (and power slide) anywhere in the two bottom corners (550 x 430 each); the
//            pedal (UI/HUD/Brake) is drawn under the finger while it is down.
//   Touch A: steer by touching the left or right side (480 x 310, stretched half the spare room up
//            and down), the arrow (UI/HUD/ArrowL/R) drawn under the finger; brake pedals drawn in
//            both bottom corners.
//   Touch B: two arrows side by side at the bottom left, the brake pedal at the bottom right.
//   All:     the power-up slot and the driver's ability (their 250 x 150 touch rects about the
//            HUD's slot and ability) and the pause button (UI/HUD/Pause, top right: it pauses on
//            letting go over it, as the game's buttons do).
// - The art is drawn as the game draws it: the texture at its image rect, fully opaque; a
//   control with only a "pressed" texture draws it centred on the finger.
// Shown only while the race's game HUD is (CSS: from the countdown to the finish) and the touch
// screen is the device in use (drive-input.js).
import * as gfx from './graphics.js';

const ART = {
  brake: 'assets/ui/hud/brake.png',
  arrowL: 'assets/ui/hud/arrow_l.png',
  arrowR: 'assets/ui/hud/arrow_r.png',
  pause: 'assets/ui/hud/pause.png',
};
const ALL = ['tilt', 'touchA', 'touchB'];
// UI/HUD_Buttons: control (what it drives), methods, position, anchors and ratios, touch rect and
// image rect (x, y, w, h from the position), texture (always drawn) or pressed (only when down,
// under the finger)
const CONTROLS = [
  { control: 'brake', methods: ['tilt'], pos: [0, 720], anchor: ['left', 'bottom'], touch: [-100, -430, 550, 430], image: [-80, -40, 160, 80], pressed: 'brake', flipX: true },
  { control: 'brake', methods: ['tilt'], pos: [1080, 720], anchor: ['right', 'bottom'], touch: [-450, -430, 550, 430], image: [-80, -40, 160, 80], pressed: 'brake' },
  { control: 'brake', methods: ['touchA'], anchor: ['left', 'bottom'], touch: [-100, 590, 350, 150], image: [15, 625, 160, 80], texture: 'brake', flipX: true },
  { control: 'brake', methods: ['touchA', 'touchB'], anchor: ['right', 'bottom'], touch: [830, 590, 350, 150], image: [905, 625, 160, 80], texture: 'brake' },
  { control: 'left', methods: ['touchA'], anchor: ['left', 'top-bottom'], ratio: [1, 0.5], touch: [-100, 275, 480, 310], image: [-65, -65, 130, 130], pressed: 'arrowL' },
  { control: 'right', methods: ['touchA'], anchor: ['right', 'top-bottom'], ratio: [1, 0.5], touch: [700, 275, 480, 310], image: [-65, -65, 130, 130], pressed: 'arrowR' },
  { control: 'left', methods: ['touchB'], anchor: ['left', 'bottom'], touch: [0, 540, 180, 180], image: [25, 580, 130, 130], texture: 'arrowL' },
  { control: 'right', methods: ['touchB'], anchor: ['left', 'bottom'], touch: [180, 540, 180, 180], image: [205, 580, 130, 130], texture: 'arrowR' },
  { control: 'powerUp', methods: ALL, pos: [1000, 190], anchor: ['right', 'top'], ratio: [1, 0.5], touch: [-75, -75, 250, 150] },
  { control: 'ability', methods: ALL, pos: [80, 188], anchor: ['left', 'top'], ratio: [1, 0.5], touch: [-175, -75, 250, 150] },
  { control: 'pause', methods: ALL, pos: [1050, 30], anchor: ['right', 'top'], touch: [-60, -30, 190, 90], image: [-25, -25, 50, 50], texture: 'pause' },
];
const SHIFT = { left: [-1, -1], right: [1, 1], 'left-right': [-1, 1], top: [-1, -1], bottom: [1, 1], 'top-bottom': [-1, 1] };

// The window's size, kept from its resize events: reading innerWidth / innerHeight each frame makes
// the browser lay the page out again then and there (the HUD's text has just changed), which on a
// phone cost more than all the rest of the controls.
const viewport = { w: innerWidth, h: innerHeight };
const remember = () => {
  viewport.w = innerWidth;
  viewport.h = innerHeight;
};
addEventListener('resize', remember);
addEventListener('orientationchange', remember);

export class TouchControls {
  /** layer: the race HUD's .touch-hud; onPause: called when the pause button is let go over. */
  constructor(layer, onPause) {
    this.layer = layer;
    this.hud = layer.closest('.race-hud');
    this.game = this.hud?.querySelector('.race-hud__game');
    this.onPause = onPause;
    this.method = null;
    this.on = false;
    this.layoutKey = '';
    this.fingers = new Map();          // pointerId -> { x, y, pause (started on the pause button) }
    this.held = {};                    // control -> down at the last read
    this.controls = CONTROLS.map((c) => ({ ...c, pos: c.pos ?? [0, 0], ratio: c.ratio ?? [1, 1], box: null, img: null, at: null }));
    for (const c of this.controls) {
      if (!c.texture && !c.pressed) continue;
      const img = document.createElement('img');
      img.className = `touch-hud__image${c.flipX ? ' is-flipped' : ''}`;
      img.src = ART[c.texture ?? c.pressed];
      img.alt = '';
      img.draggable = false;
      img.hidden = true;
      layer.append(img);
      c.img = img;
    }
    this.onDown = (e) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      const pause = this.#pauseAt(e.clientX, e.clientY);
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, pause });
    };
    this.onMove = (e) => {
      const finger = this.fingers.get(e.pointerId);
      if (!finger) return;
      finger.x = e.clientX;
      finger.y = e.clientY;
    };
    this.onUp = (e) => {
      const finger = this.fingers.get(e.pointerId);
      if (!finger) return;
      this.fingers.delete(e.pointerId);
      if (e.type === 'pointerup' && finger.pause && this.#pauseAt(e.clientX, e.clientY)) this.onPause?.();
    };
    this.onMenu = (e) => e.preventDefault();     // no long-press menu
    layer.addEventListener('pointerdown', this.onDown);
    layer.addEventListener('pointermove', this.onMove);
    layer.addEventListener('pointerup', this.onUp);
    layer.addEventListener('pointercancel', this.onUp);
    layer.addEventListener('contextmenu', this.onMenu);
  }

  /** Shown or not (the touch screen in use), with the controls of `method`. */
  show(on, method) {
    if (on !== this.on) {
      this.on = on;
      this.layer.hidden = !on;
      if (!on) this.fingers.clear();
    }
    if (method !== this.method) {
      this.method = method;
      this.layer.dataset.method = method;
      this.layoutKey = '';
    }
  }

  /** Whether the HUD is on the screen now: shown, with the race's game HUD (the CSS hides it
   * otherwise), not paused. (Read from the attributes: no layout work each frame.) */
  get visible() {
    return this.on && !this.hud?.hidden && !this.game?.hidden && !this.hud?.classList.contains('is-paused');
  }

  /** The controls now: { left, right, brake } held (0 or 1), { powerUp, ability } pressed since
   * the last read. Off screen: nothing. */
  read() {
    const out = { left: 0, right: 0, brake: 0, powerUp: false, ability: false };
    this.isVisible = this.visible;
    if (!this.isVisible) {
      this.fingers.clear();
      this.held = {};
      return out;
    }
    this.#layout();
    const down = {};
    for (const c of this.controls) {
      if (!c.methods.includes(this.method) || c.control === 'pause') continue;
      let at = null;
      for (const finger of this.fingers.values()) {
        if (inside(c.box, finger.x, finger.y)) at = finger;
      }
      if (at) down[c.control] = true;
      if (c.pressed && c.img) this.#follow(c, at);
    }
    out.left = down.left ? 1 : 0;
    out.right = down.right ? 1 : 0;
    out.brake = down.brake ? 1 : 0;
    out.powerUp = Boolean(down.powerUp && !this.held.powerUp);
    out.ability = Boolean(down.ability && !this.held.ability);
    this.held = down;
    return out;
  }

  dispose() {
    this.layer.removeEventListener('pointerdown', this.onDown);
    this.layer.removeEventListener('pointermove', this.onMove);
    this.layer.removeEventListener('pointerup', this.onUp);
    this.layer.removeEventListener('pointercancel', this.onUp);
    this.layer.removeEventListener('contextmenu', this.onMenu);
    for (const c of this.controls) c.img?.remove();
    this.layer.hidden = true;
  }

  #pauseAt(x, y) {
    this.#layout();
    const pause = this.controls.find((c) => c.control === 'pause');
    return inside(pause.box, x, y);
  }

  /** Screen rectangles for the screen's size now (the menus' area: the Safe Zone). */
  #layout() {
    const { w, h } = viewport;
    const safe = gfx.get('safeZone') ?? 1;
    const key = `${w}x${h}@${safe}/${this.method}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    const g = Math.min((h * safe) / 720, (w * safe) / 1080);
    const L = { cx: w / 2, cy: h / 2, g, spare: [Math.max(0, (w * safe - 1080 * g) / 2), Math.max(0, (h * safe - 720 * g) / 2)] };
    for (const c of this.controls) {
      c.box = rect(L, c, c.touch);
      if (!c.img) continue;
      const on = c.methods.includes(this.method);
      c.imageBox = rect(L, c, c.image);
      c.img.style.width = `${c.imageBox.w}px`;
      c.img.style.height = `${c.imageBox.h}px`;
      if (c.texture) {
        c.img.style.left = `${c.imageBox.x}px`;
        c.img.style.top = `${c.imageBox.y}px`;
        c.img.hidden = !on;
      } else {
        c.img.hidden = true;
        c.at = null;
      }
    }
  }

  /** A pressed-only image: centred on the finger while it is down. */
  #follow(c, finger) {
    const at = finger ? `${finger.x},${finger.y}` : null;
    if (at === c.at) return;
    c.at = at;
    c.img.hidden = !finger;
    if (!finger) return;
    c.img.style.left = `${finger.x - c.imageBox.w / 2}px`;
    c.img.style.top = `${finger.y - c.imageBox.h / 2}px`;
  }
}

/** A rect (x, y, w, h about the control's position, layout units) on the screen, anchored. */
function rect(L, c, [x, y, w, h]) {
  const out = {
    x: L.cx + (c.pos[0] + x - 540) * L.g,
    y: L.cy + (c.pos[1] + y - 360) * L.g,
    w: w * L.g,
    h: h * L.g,
  };
  for (let axis = 0; axis < 2; axis++) {
    const shift = SHIFT[c.anchor[axis]];
    if (!shift) continue;
    const room = c.ratio[axis] * L.spare[axis];
    const [start, end] = axis === 0 ? ['x', 'w'] : ['y', 'h'];
    out[start] += shift[0] * room;
    out[end] += (shift[1] - shift[0]) * room;
  }
  return out;
}

function inside(box, x, y) {
  return Boolean(box) && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}
