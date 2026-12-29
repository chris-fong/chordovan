import type { ChordParts } from '../analysis/types.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}
/** Text with sharps and flats set a little closer, as in print. */
function withSigns<E extends HTMLElement>(e: E, text: string): E {
  for (const part of text.split(/([\u266F\u266D])/)) if (part) e.append(part === '\u266F' || part === '\u266D' ? el('span', part === '\u266D' ? 'sign flat' : 'sign', part) : part);
  return e;
}
/** Root and minor sign at full size, the rest raised. */
export function chordNodes(p: ChordParts, cut: 'drawn' | 'typed'): HTMLElement[] {
  const minor = /^m(?!aj)/.test(p.quality), rest = minor ? p.quality.slice(1) : p.quality, out = [withSigns(el('span'), p.root + (minor ? 'm' : ''))];
  if (rest) out.push(withSigns(el('sup', rest === '+' ? 'plus' : ''), rest));
  if (p.bass) out.push(cut === 'drawn' ? el('span', 'slash') : el('span', 'cut', '/'), withSigns(el('span', 'bass'), p.bass));
  return out;
}
/** Shrinks text until it fits its box, never below `least` px. */
export function fit(box: HTMLElement, least = 12): void {
  box.style.fontSize = '';
  if (box.scrollWidth <= box.clientWidth) return;
  const size = parseFloat(getComputedStyle(box).fontSize);
  let px = Math.max(least, Math.floor((size * box.clientWidth) / box.scrollWidth));
  box.style.fontSize = `${px}px`;
  while (box.scrollWidth > box.clientWidth && px > least) box.style.fontSize = `${--px}px`;
}
