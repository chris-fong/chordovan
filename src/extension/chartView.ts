import type { Cell, Measure } from './chartLayout.ts';
import { chordNodes, el, fit } from './draw.ts';
import type { ChordView } from './timeline.ts';

const LEAST_PX = 10;

/** Six bars around the one being heard, in number notation. */
export class ChartView {
  readonly root = el('div', 'chart');
  #shown = '';

  show(measures: Measure<ChordView>[]): void {
    const id = JSON.stringify(measures);
    if (id === this.#shown) return;
    this.#shown = id;
    const boxes = measures.map((m, k) => {
      const last = measures[k + 1]?.line !== m.line, box = el('div', last ? 'measure last' : 'measure');
      box.append(...m.cells.map((c) => this.#cell(c)));
      if (last && measures[k - 1]?.line !== m.line) box.style.gridColumn = '1';
      return box;
    });
    this.root.replaceChildren(...boxes);
    boxes.forEach((b) => fit(b, LEAST_PX));
  }

  #cell(c: Cell<ChordView>): HTMLElement {
    const box = el('span', `beat lines-${c.lines}`);
    box.append(...c.slots.map((s) => {
      if (s.kind !== 'chord') return el('span', s.kind, s.kind === 'hold' ? '\u00B7' : '\u00A0');
      const e = el('span', `written${s.again ? ' again' : ''}${s.now ? ' on' : ''}`);
      e.append(...(s.parts ? chordNodes(s.parts, 'typed') : [s.name]));
      return e;
    }));
    return box;
  }
}
