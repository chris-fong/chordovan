import type { BarStrip } from './barStrip.ts';
import { chordNodes, el, fit } from './draw.ts';
import type { ChordView, Moment } from './timeline.ts';

/** Four chords in a row above one bar. */
export class NowView {
  readonly row = el('div', 'row');
  readonly bar = el('div', 'bar none');
  readonly #slots = { previous: el('div', 'chord near previous'), current: el('div', 'chord now'), next: el('div', 'chord near next'), after: el('div', 'chord near after') };
  readonly #head = el('div', 'head');
  #shown = '';
  #strip = '';

  constructor() { this.row.append(...Object.values(this.#slots)); }

  message(text: string): void { this.clear(); this.#slots.current.textContent = text; }
  clear(): void { this.#shown = ''; for (const s of Object.values(this.#slots)) { s.replaceChildren(); s.style.fontSize = ''; s.removeAttribute('aria-label'); } }

  chords(m: Moment): void {
    const id = [m.previous, m.current, m.next, m.after].map((c) => c?.name ?? '').join('|');
    if (id === this.#shown) return;
    this.#shown = id;
    for (const k of ['previous', 'current', 'next', 'after'] as const) this.#draw(this.#slots[k], m[k]);
  }

  #draw(box: HTMLElement, c: ChordView | null): void {
    box.replaceChildren(...(c ? (c.parts ? chordNodes(c.parts, 'drawn') : [c.name]) : []));
    if (c) box.setAttribute('aria-label', c.name); else box.removeAttribute('aria-label');
    fit(box);
  }

  strip(s: BarStrip | null, stepped: boolean): void {
    this.bar.classList.toggle('none', !s);
    if (!s) { this.#strip = ''; return; }
    if (s.id !== this.#strip) {
      this.#strip = s.id;
      const at = (e: HTMLElement, x: number) => { e.style.left = `${x * 100}%`; return e; };
      this.bar.replaceChildren(...s.ticks.map((t) => at(el('div', `tick ${t.kind}`), t.x)), ...s.marks.map((x) => at(el('div', 'mark'), x)), this.#head);
    }
    const x = stepped ? Math.floor(s.head * s.ticks.length) / s.ticks.length : s.head;
    this.#head.style.transform = `translateX(${x * 100}%)`;
  }
}
