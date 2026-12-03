// The race HUD's power-up slot (top right) and driver ability (top left), drawn as the game draws
// them (UI/HUD_Buttons: VuHUDPowerUpSlotEntity, VuHUDCharacterAbilityEntity; exe 0x140117a80,
// 0x140118100, 0x14010c5f0, 0x14010c6d0), in the 1080 x 720 layout (powerups.json hud):
// - The slot: UI/HUD/PowerupFrame_Big, and on it the power-up's icon. A new icon springs in from
//   nothing (acceleration (1 - scale) x 65 - speed x 5); when the power-up is used up or replaced,
//   the old icon grows to twice its size over half a second as it fades. While the slot machine
//   spins, the icon changes every 0.1 s through the power-ups the player owns (in name order).
//   With more than one charge left, the count shows at the icon's top left (font HUD_Powerup).
// - The ability: a dark disc (Back Color) with a ring between radii 49 and 62 filling clockwise
//   (Fill Color) as the ability charges, the frame UI/HUD/AbilityFrame_Big and the driver's
//   ability image, greyed until it is ready. Once it is, and until it is used, rings
//   (UI/HUD/AbilityFrame_Alert) keep spreading from it (the pfx UI/CharacterAbilityAlert).
// - A hit (VuHUDHitNotificationEntity, 0x140111830, 0x140111b10, 0x140111be0): the attacker's
//   face, an arrow and what hit the player (the effect's HitNotification image), at the bottom
//   middle. Hits queue up and show one at a time for 2 s (Duration), fading over the last 0.25 s
//   (FadeTime); each picture springs in from nothing (a damped spring of 2 Hz, damping ratio 0.5),
//   the arrow and the effect a quarter of a second after the face.
import { dampedSpring } from './power-ups.js';

const HIT = { duration: 2, fade: 0.25, frequency: 2, damping: 0.5, arrowDelay: 0.25, effectDelay: 0.25 };

export class PowerUpHud {
  constructor(element, data) {
    this.element = element;
    this.data = data;
    const $ = (selector) => element.querySelector(selector);
    this.slot = $('.power-up-slot');
    this.charges = $('.power-up-slot__charges');
    this.spinIcon = $('.power-up-slot__spin');
    this.ability = $('.ability');
    this.abilityIcon = $('.ability__icon');
    this.alert = $('.ability__alert');
    this.hitBox = $('.hit-notice');
    this.hitParts = [$('.hit-notice__face'), $('.hit-notice__arrow'), $('.hit-notice__effect')];
    const hud = data.hud.slot;
    this.spring = hud.springCoeff;
    this.damping = hud.dampingCoeff;
    this.fadeScale = hud.fadeOutScale;
    this.fadeTime = hud.fadeOutTime;
    // the slot machine's reel: every power-up, in the order of the game's set of owned names
    this.reel = Object.keys(data.powerUps).sort();
    this.icons = [];           // { img, seq, scale, speed, state: 'in' | 'out' | 'fade' }
    this.shownSeq = 0;
    this.hits = [];            // { portrait, image, t }
  }

  /** Up for a race with this driver (their ability image). */
  show(driverId) {
    this.element.hidden = false;
    // every icon goes, the last race's too (each race has its own HUD object on the same page)
    for (const img of this.slot.querySelectorAll('.power-up-slot__icon')) img.remove();
    this.icons = [];
    this.shownSeq = 0;
    this.spinIcon.hidden = true;
    this.charges.textContent = '';
    this.abilityIcon.src = `assets/${this.data.drivers[driverId]?.icon ?? ''}`;
    this.hitBox.hidden = true;
    this.hits = [];
  }

  hide() {
    this.element.hidden = true;
  }

  /** Each frame: slot { seq, name, charges, spinning, spinTime }, ability { charge 0..1, used },
   * alpha: the HUD's fade. */
  update(dt, slot, ability, alpha = 1) {
    this.element.style.opacity = String(alpha);
    this.#slot(dt, slot);
    this.#ability(ability);
    this.#hit(dt);
  }

  #slot(dt, slot) {
    // the icons' springs (0x140117a80)
    for (const icon of this.icons) {
      if (icon.state === 'fade') {
        icon.scale += ((this.fadeScale - 1) * dt) / this.fadeTime;
        icon.done = icon.scale >= this.fadeScale;
      } else {
        const target = icon.state === 'in' ? 1 : 0;
        const a = (target - icon.scale) * this.spring - icon.speed * this.damping;
        icon.scale += a * 0.5 * dt * dt + icon.speed * dt;
        icon.speed += a * dt;
        if (icon.state === 'out') icon.done = icon.scale <= 0;
      }
    }
    // a different power-up in the slot: the old icons go (slot 0 grows and fades), the new springs in
    const seq = slot && !slot.spinning && slot.charges > 0 ? slot.seq : 0;
    if (seq !== this.shownSeq) {
      for (const icon of this.icons) {
        icon.state = 'fade';
        icon.speed = 0;
        icon.scale = Math.max(icon.scale, 0);
      }
      if (seq) {
        const img = document.createElement('img');
        img.className = 'power-up-slot__icon';
        img.alt = '';
        img.src = `assets/${this.data.powerUps[slot.name].icon}`;
        this.slot.insertBefore(img, this.charges);
        this.icons.push({ img, seq, scale: 0, speed: 0, state: 'in' });
      }
      this.shownSeq = seq;
    }
    // while the slot machine spins, no icons: the reel instead
    if (slot?.spinning) {
      for (const icon of this.icons) icon.img.remove();
      this.icons = [];
      const name = this.reel[Math.floor(slot.spinTime / this.data.slotMachine.tick) % this.reel.length];
      const src = `assets/${this.data.powerUps[name].icon}`;
      if (this.spinIcon.dataset.name !== name) {
        this.spinIcon.src = src;
        this.spinIcon.dataset.name = name;
      }
      this.spinIcon.hidden = false;
    } else this.spinIcon.hidden = true;
    this.icons = this.icons.filter((icon) => {
      if (icon.done) icon.img.remove();
      return !icon.done;
    });
    // draw (0x140118100): scaled about the icon's middle; fading ones lose their alpha past 1
    let count = '';
    for (const icon of this.icons) {
      let alpha = Math.min(icon.scale, 1);
      if (icon.state === 'fade') alpha = icon.scale > 1 ? Math.max(0, 1 - (icon.scale - 1) / (this.fadeScale - 1)) : 1;
      icon.img.style.scale = String(Math.max(icon.scale, 0));
      icon.img.style.opacity = String(Math.max(alpha, 0));
      if (icon.seq === seq && slot.charges > 1) {
        count = String(slot.charges);
        this.charges.style.setProperty('--scale', String(Math.max(icon.scale, 0)));
      }
    }
    if (this.charges.textContent !== count) this.charges.textContent = count;
  }

  #ability(ability) {
    const charge = ability ? Math.max(0, Math.min(1, ability.charge)) : 0;
    this.ability.style.setProperty('--fill', charge.toFixed(4));
    const ready = !!ability && !ability.used && charge >= 1;
    this.ability.classList.toggle('is-charging', charge < 1);
    this.alert.hidden = !ready;
  }

  /** The player was hit: by whom (their portrait) and with what (the effect's HitNotification
   * image). */
  hit(portrait, image) {
    this.hits.push({ portrait, image, t: 0 });
  }

  #hit(dt) {
    const hit = this.hits[0];
    if (hit) {
      hit.t += dt;
      if (hit.t >= HIT.duration) this.hits.shift();
    }
    const shown = this.hits[0];
    this.hitBox.hidden = !shown;
    if (!shown) return;
    const [face, arrow, effect] = this.hitParts;
    if (face.dataset.src !== shown.portrait) face.src = `assets/${(face.dataset.src = shown.portrait)}`;
    if (effect.dataset.src !== shown.image) effect.src = `assets/${(effect.dataset.src = shown.image)}`;
    const start = HIT.duration - HIT.fade;
    const fade = shown.t <= start ? 0 : Math.min(1, (shown.t - start) / HIT.fade);
    this.hitBox.style.opacity = String(1 - fade);
    const pop = (t) => {
      const spring = { value: 0, velocity: 0 };
      dampedSpring(spring, 1, Math.max(t, 0), HIT.frequency * 2 * Math.PI, HIT.damping);
      return String(Math.max(spring.value, 0));
    };
    face.style.scale = pop(shown.t);
    arrow.style.scale = pop(shown.t - HIT.arrowDelay);
    effect.style.scale = pop(shown.t - HIT.effectDelay);
  }
}
