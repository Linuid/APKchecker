// Online: the other players' names over their cars (race/net-race.js), in the HUD's outlined
// lettering: hidden while the car is behind the camera or blinking, fading out far away.
import * as THREE from 'three';

const NEAR = 60;                // m: fully there
const FAR = 150;                // m: gone
const ABOVE = 2.2;              // m over the car's origin

export class NameTags {
  /** parent: the race's HUD element (it covers the window). */
  constructor(parent) {
    this.element = document.createElement('div');
    this.element.className = 'name-tags';
    parent.append(this.element);
    this.tags = [];
  }

  add(racer, name) {
    const tag = document.createElement('p');
    tag.className = 'name-tag hud-small-font';
    tag.textContent = name;
    tag.hidden = true;
    this.element.append(tag);
    this.tags.push({ racer, tag });
  }

  /** Each frame drawn: every name over its car as the camera sees it (canvas: the scene's). */
  update(camera, canvas) {
    const box = canvas.getBoundingClientRect();
    for (const { racer, tag } of this.tags) {
      let show = !racer.gone && !racer.hidden;
      if (show) {
        racer.root.getWorldPosition(TMP);
        TMP.y += ABOVE;
        const distance = TMP.distanceTo(camera.position);
        TMP.project(camera);
        show = distance < FAR && TMP.z < 1 && Math.abs(TMP.x) < 1.2 && Math.abs(TMP.y) < 1.2;
        if (show) {
          const x = box.left + ((TMP.x + 1) / 2) * box.width;
          const y = box.top + ((1 - TMP.y) / 2) * box.height;
          tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
          tag.style.opacity = Math.min(1, (FAR - distance) / (FAR - NEAR)).toFixed(3);
        }
      }
      if (tag.hidden === show) tag.hidden = !show;
    }
  }

  dispose() {
    this.element.remove();
    this.tags = [];
  }
}

const TMP = new THREE.Vector3();
