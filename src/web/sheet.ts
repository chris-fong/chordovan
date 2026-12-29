import type { Cell, Measure } from '../extension/chartLayout.ts';
import { chordNodes, el, fit } from '../extension/draw.ts';
import { Glide } from '../extension/glide.ts';
import type { ChordView } from '../extension/timeline.ts';

const LEAST_PX = 11, MARGIN_PX = 28;

/** The whole chart, on paper. Marks the chord and the bar being heard, and turns the page along with the song until the reader scrolls. */
export class Sheet {
  readonly root = el('div', 'sheet');
  readonly #glide = new Glide(document.scrollingElement as HTMLElement, 'scrollTop');
  readonly #under: HTMLElement;
  #written: { at: number; e: HTMLElement }[] = [];
  #bars: { at: number; e: HTMLElement }[] = [];
  #lit: HTMLElement | null = null;
  #bar: HTMLElement | null = null;
  #follows = true;

  /** `under` floats over the top of the page: lines behind it cannot be read. */
  constructor(seek: (sec: number) => void, under: HTMLElement) {
    this.#under = under;
    this.root.addEventListener('click', (e) => { const sec = (e.target as Element).closest<HTMLElement>('[data-sec]')?.dataset.sec; if (sec !== undefined) { this.follow(); seek(+sec); } });
    for (const n of ['wheel', 'touchmove'] as const) addEventListener(n, () => { this.#glide.stop(); this.#follows = false; }, { passive: true });
  }

  follow(): void { this.#follows = true; }
  clear(): void { this.root.replaceChildren(); this.#written = []; this.#bars = []; this.#lit = this.#bar = null; this.#follows = true; }

  show(measures: Measure<ChordView>[], bars: number, marks: Map<number, string>): void {
    this.#written = []; this.#bars = []; this.#lit = this.#bar = null;
    this.root.style.gridTemplateColumns = `repeat(${bars}, minmax(0, 1fr))`;
    const boxes = measures.map((m, k) => {
      const last = measures[k + 1]?.line !== m.line, opens = measures[k - 1]?.line !== m.line, box = el('div', `measure${last ? ' last' : ''}${k === measures.length - 1 ? ' final' : ''}`), row = el('div', 'cells'), mark = marks.get(m.bar);
      row.append(...m.cells.map((c) => this.#cell(c)));
      if (opens) { box.style.gridColumn = '1'; if (m.bar > 0) box.append(el('span', 'number', String(m.bar))); }
      if (mark) box.append(el('span', 'mark', mark));
      box.append(row); box.dataset.sec = String(m.start); this.#bars.push({ at: m.start, e: box });
      return box;
    });
    this.root.replaceChildren(...boxes);
    for (const b of this.root.querySelectorAll<HTMLElement>('.cells')) fit(b, LEAST_PX);
  }

  #cell(c: Cell<ChordView>): HTMLElement {
    const box = el('span', `beat lines-${c.lines}`);
    if (c.t !== undefined) box.dataset.sec = String(c.t);
    box.append(...c.slots.map((s) => {
      if (s.kind !== 'chord') return el('span', s.kind, s.kind === 'hold' ? '\u00B7' : '\u00A0');
      const e = el('button', `written${s.again ? ' again' : ''}`); e.type = 'button';
      e.append(...(s.parts ? chordNodes(s.parts, 'typed') : [s.name])); e.dataset.sec = String(s.at); e.setAttribute('aria-label', s.name);
      this.#written.push({ at: s.at, e }); return e;
    }));
    return box;
  }

  /** `sec` is the moment being heard. */
  at(sec: number, playing: boolean): void {
    const lit = this.#written.findLast((w) => w.at <= sec)?.e ?? null, bar = this.#bars.findLast((b) => b.at <= sec + 0.05)?.e ?? null;
    if (lit !== this.#lit) { this.#lit?.classList.remove('on'); lit?.classList.add('on'); this.#lit = lit; }
    if (bar === this.#bar) return;
    this.#bar?.classList.remove('on'); bar?.classList.add('on'); this.#bar = bar;
    if (!bar || !playing) return;
    const r = bar.getBoundingClientRect(), top = this.#under.getBoundingClientRect().bottom + MARGIN_PX, seen = r.top >= top - MARGIN_PX && r.bottom <= innerHeight - MARGIN_PX;
    if (seen) { this.#follows = true; return; }                       // the reader has come back to the song
    if (this.#follows && this.root.getBoundingClientRect().top < innerHeight) this.#glide.to(document.scrollingElement!.scrollTop + r.top - top);
  }
}
