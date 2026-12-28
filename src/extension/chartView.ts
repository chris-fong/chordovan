import type { Cell, Measure } from './chartLayout.ts';
import { chordNodes, el, fit } from './draw.ts';
import { Following, Glide } from './glide.ts';
import type { ChordView } from './timeline.ts';

const LEAST_PX = 10;

/** The song's bars in number notation, two a line. Follows the line being heard, with the one before it above. */
export class ChartView {
  readonly root = el('div', 'chart scrolls');
  readonly #glide = new Glide(this.root, 'scrollTop');
  readonly #following = new Following();
  #measures: Measure<ChordView>[] = [];
  #shown = '';
  #written: { at: number; e: HTMLElement }[] = [];
  #lines: { start: number; e: HTMLElement }[] = [];
  #lit: HTMLElement | null = null;
  #line = -1;

  constructor() { for (const n of ['wheel', 'touchmove'] as const) this.root.addEventListener(n, () => { this.#glide.stop(); this.#following.look(performance.now()); }, { passive: true }); }

  follow(): void { this.#following.back(); }

  /** `sec` is the moment being heard. */
  show(measures: Measure<ChordView>[], sec: number, paused: boolean): void {
    const fresh = measures !== this.#measures && this.#draw(measures);
    const lit = this.#written.findLast((w) => w.at <= sec)?.e ?? null;
    if (lit !== this.#lit) { this.#lit?.classList.remove('on'); lit?.classList.add('on'); this.#lit = lit; }
    const line = Math.max(0, this.#lines.findLastIndex((l) => l.start <= sec + 0.05));
    const follows = this.#following.follows(performance.now(), paused);
    this.root.classList.toggle('away', !follows || this.#glide.moving);
    if (!follows) { this.#line = -2; return; }
    if (line !== this.#line || fresh) { this.#line = line; this.#glide.to((this.#lines[Math.max(0, line - 1)]?.e.offsetTop ?? 0), fresh); }
  }

  #draw(measures: Measure<ChordView>[]): boolean {
    this.#measures = measures;
    const id = JSON.stringify(measures);
    if (id === this.#shown) return false;
    this.#shown = id; this.#written = []; this.#lines = []; this.#lit = null;
    const boxes = measures.map((m, k) => {
      const last = measures[k + 1]?.line !== m.line, opens = measures[k - 1]?.line !== m.line, box = el('div', last ? 'measure last' : 'measure');
      box.append(...m.cells.map((c) => this.#cell(c)));
      if (opens) { box.style.gridColumn = '1'; this.#lines.push({ start: m.start, e: box }); }        // a pickup has a line to itself
      return box;
    });
    this.root.replaceChildren(...boxes);
    boxes.forEach((b) => fit(b, LEAST_PX));
    return true;
  }

  #cell(c: Cell<ChordView>): HTMLElement {
    const box = el('span', `beat lines-${c.lines}`);
    if (c.t !== undefined) box.dataset.sec = String(c.t);
    box.append(...c.slots.map((s) => {
      if (s.kind !== 'chord') return el('span', s.kind, s.kind === 'hold' ? '\u00B7' : '\u00A0');
      const e = el('span', `written${s.again ? ' again' : ''}`);
      e.append(...(s.parts ? chordNodes(s.parts, 'typed') : [s.name])); e.dataset.sec = String(s.at); e.setAttribute('role', 'button'); e.setAttribute('aria-label', s.name);
      this.#written.push({ at: s.at, e }); return e;
    }));
    return box;
  }
}
