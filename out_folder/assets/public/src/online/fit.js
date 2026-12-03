// The game's Shrink To Fit for the online screens' text: a line wider than its room is drawn
// smaller (its --fit scale; the CSS applies it). Unlike card-list.js's, it measures the text's
// laid-out width, so it fits right even while the panel around it is still springing in.

/** Fits `element` (a line of text) into `width` layout units. */
export function fitText(element, width) {
  element.style.setProperty('--fit', '1');
  const wide = element.offsetWidth / unit();
  element.style.setProperty('--fit', String(wide > width ? width / wide : 1));
}

/** The same by its font size (for text whose scale a transition drives): `size` is its font's
 * size in layout units. */
export function fitFont(element, width, size) {
  element.style.fontSize = '';
  const wide = element.offsetWidth / unit();
  if (wide > width) element.style.fontSize = `calc(var(--g) * ${(size * width / wide).toFixed(2)})`;
}

/** One layout unit in pixels (as the CSS --g). */
export function unit() {
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe')) || 1;
  return Math.min((innerHeight * safe) / 720, (innerWidth * safe) / 1080);
}

/** "Sam", "Sam and Kim", "Sam, Kim and Alex". */
export function nameList(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}
