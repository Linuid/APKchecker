// The loading screen: logo, progress bar between two checkered flags, "Loading...".

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class LoadingScreen {
  constructor(element) {
    this.element = element;
    this.fill = element.querySelector('.loading__fill');
    this.track = element.querySelector('.loading__track');
    this.text = element.querySelector('.loading__text');
    this.shownAt = performance.now();
    this.value = 0;
  }

  /** Progress from 0 to 1. It never goes backwards. */
  set progress(value) {
    this.value = Math.max(this.value, Math.min(1, value));
    const percent = Math.round(this.value * 100);
    this.fill.style.width = `${percent}%`;
    this.track.setAttribute('aria-valuenow', String(percent));
  }

  get progress() {
    return this.value;
  }

  /** The word before the dots ("Loading", "Downloading the game"). */
  label(text) {
    const node = this.text.firstChild;
    if (node?.nodeType === Node.TEXT_NODE) node.nodeValue = text;
  }

  /** Replace "Loading..." with a message (used when something can't load). */
  message(text) {
    this.text.textContent = text;
  }

  /** Up again, empty (as the game shows it while a race loads and on the way back). */
  show() {
    this.value = -1;
    this.progress = 0;
    this.shownAt = performance.now();
    this.element.classList.remove('is-done');
    this.element.hidden = false;
  }

  /** Fill the bar, keep the screen up for at least `minimum` ms, then fade it out. */
  async finish(minimum = 1400) {
    this.progress = 1;
    await wait(Math.max(0, minimum - (performance.now() - this.shownAt)) + 300);
    this.element.classList.add('is-done');
    await wait(560);
    this.element.hidden = true;
  }
}
