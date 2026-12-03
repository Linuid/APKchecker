// The Pro Tip on the main menu's board, drawn like the game's (a VuPosterEntity showing the UI
// template UI/Poster_Tips): a 280 x 320 texture on a quad standing in the scene (placed by
// title.json's posters). On it: the paper (UI/Leaderboard_Paper), "Pro Tip" in font
// Leaderboard_Header (35, black at 200/255, its baseline 80 above the middle, shrunk to fit 200
// wide) and a tip in font Leaderboard_Tip (22, (60, 40, 20) at 200/255, wrapped to 200 wide,
// left-aligned and centred in the 190 below the heading). The game picks a new tip each time the
// main menu opens, never the same one twice in a row; these tips are this web version's own.
import * as THREE from 'three';

const TIPS = [
  'Got a controller? Plug in any Xbox, PlayStation or Switch pad and press a button to wake it up.',
  'No music yet? Your browser waits for your first click or key press, then the beach party starts.',
  'Game feeling slow? Lower the Resolution in Settings > Graphics for a smoother ride.',
  'Laptop with two graphics cards? Settings > Graphics shows which one is drawing the game.',
  'TV cutting off the edges? Shrink the picture with Safe Zone in Settings > Graphics.',
  'Tap the brakes while you turn to start a powerslide. Hold it for a burst of speed!',
  'Hit Powerup just before the countdown says GO for a jump start.',
  'Every track hides secret shortcuts. Keep your eyes open on the first lap!',
  'Online Multiplayer is here: race up to 10 friends on phones, PCs and browsers.',
  'Try clicking the sky on the Credits screen for some fireworks.',
  'Your settings stay saved in this browser, even after you close the game.',
  // Someless Tricks, who made this online version
  'Sunset Summit is a brand-new track by Someless Tricks: one lap from a mountain top to an ice finish.',
  'Join the Someless Tricks crew on WhatsApp or Telegram: the buttons on the title screen take you there.',
  'Hosting an online race? Tap the red X on a racer\'s row to remove someone who never gets ready.',
  'Beach Buggy Racing Online is made by Someless Tricks. Thanks for racing with us!',
];
const SIZE = [280, 320];              // the texture, in UI units
const SCALE = 4;                      // canvas pixels per UI unit: sharp from close up
const INK_HEADING = 'rgba(0, 0, 0, 0.784)';
const INK_TIP = 'rgba(60, 40, 20, 0.784)';

export class TipPoster {
  /** poster: title.json's { position, rotation, halfSize }; paper: the loaded paper image. */
  constructor(poster, paper) {
    this.paper = paper;
    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE[0] * SCALE;
    this.canvas.height = SIZE[1] * SCALE;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;          // the scene works in the game's colours
    this.texture.anisotropy = 4;
    const [w, h] = poster.halfSize;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, 2 * h),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, fog: false }));
    this.mesh.position.set(...poster.position);
    this.mesh.quaternion.set(...poster.rotation);
    this.last = -1;
    this.next();
  }

  /** A new tip, not the one showing now. */
  next() {
    let i = Math.floor(Math.random() * (this.last < 0 ? TIPS.length : TIPS.length - 1));
    if (this.last >= 0 && i >= this.last) i++;
    this.last = i;
    this.#draw(TIPS[i]);
  }

  #draw(tip) {
    const c = this.canvas.getContext('2d');
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    c.clearRect(0, 0, SIZE[0], SIZE[1]);
    c.drawImage(this.paper, 0, 0, SIZE[0], SIZE[1]);
    const centre = [SIZE[0] / 2, SIZE[1] / 2];
    // heading: centred, its baseline 80 above the middle, shrunk to fit 200 wide
    c.fillStyle = INK_HEADING;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    let size = 35;
    c.font = `${size}px "BBR Title"`;
    const wide = c.measureText('Pro Tip').width;
    if (wide > 200) c.font = `${(size *= 200 / wide)}px "BBR Title"`;
    c.fillText('Pro Tip', centre[0], centre[1] - 80);
    // the tip: wrapped to 200 wide, centred in its 190-high box that starts 75 above the middle
    c.fillStyle = INK_TIP;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = '22px "BBR Title"';
    const lines = wrap(c, tip, 200);
    const step = 22 * 1.1;                                  // the font's line height
    const top = centre[1] - 75 + (190 - lines.length * step) / 2;
    lines.forEach((line, k) => c.fillText(line, centre[0] - 100, top + (k + 0.5) * step));
    this.texture.needsUpdate = true;
  }
}

/** The words of `text` in lines no wider than `width`. */
function wrap(c, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const tried = line ? `${line} ${word}` : word;
    if (line && c.measureText(tried).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = tried;
    }
  }
  if (line) lines.push(line);
  return lines;
}
