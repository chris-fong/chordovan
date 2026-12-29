import type { BarStrip } from './barStrip.ts';
import { chordNodes, el } from './draw.ts';
import { Following, Glide } from './glide.ts';
import type { ChordView } from './timeline.ts';

/** Where the chord being heard stands, from the left, so that the one before it still shows; its size; and the most room it may take, so that the next one stays in view. */
export interface Sizes { anchor: number; large: number; widest: number }
const PANEL: Sizes = { anchor: 72, large: 72, widest: 292 };

/** Every chord of the song on one ribbon, the one being heard large and always in the same place, above its bar. */
export class NowView {
  readonly row = el('div', 'row scrolls');
  readonly bar = el('div', 'bar none');
  sizes: Sizes;
  readonly #head = el('div', 'head');
  readonly #glide = new Glide(this.row, 'scrollLeft');
  readonly #following = new Following();
  #chords: ChordView[] = [];
  #items: HTMLElement[] = [];
  #at = -1;
  #away = false;
  #strip = '';

  constructor(sizes = PANEL) {
    this.sizes = sizes;
    this.row.addEventListener('wheel', (e) => {
      // a plain mouse wheel turns the ribbon too
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      e.preventDefault(); this.#look(); this.row.scrollLeft += by;
    }, { passive: false });
    this.row.addEventListener('touchmove', () => this.#look(), { passive: true });
  }

  message(text: string): void { this.clear(); this.row.replaceChildren(el('div', 'message', text)); }
  clear(): void { this.#chords = []; this.#items = []; this.#at = -1; this.#following.back(); this.#glide.stop(); this.row.replaceChildren(); }
  /** Goes back to the song at once, with a glide: a chord was chosen. */
  follow(): void { this.#following.back(); }

  chords(all: ChordView[], currentId: number | null, paused: boolean): void {
    if (all !== this.#chords) this.#fill(all);
    const at = currentId === null ? -1 : this.#chords.findIndex((c) => c.id === currentId), follows = this.#following.follows(performance.now(), paused), changed = at !== this.#at;
    if (changed) {
      const seen = follows ? null : this.#firstSeen();
      this.#mark(this.#at, false); this.#at = at; this.#mark(at, true);
      if (seen) this.row.scrollLeft += seen.item.offsetLeft - seen.left;          // what the user is looking at stays where it is
    }
    if (!follows) return;
    const goal = Math.max(0, (this.#items[at]?.offsetLeft ?? this.sizes.anchor) - this.sizes.anchor);
    // the next chord is simply there, with the sound; only coming back from elsewhere is shown as a movement
    if (this.#away) { this.#glide.to(goal); this.#away = this.#glide.moving; } else if (changed) this.#glide.to(goal, true);
  }

  #look(): void { this.#glide.stop(); this.#following.look(performance.now()); this.#away = true; }

  /** Chords that are still the same keep their place on the ribbon. */
  #fill(all: ChordView[]): void {
    let same = 0;
    while (same < all.length && all[same].id === this.#chords[same]?.id && all[same].name === this.#chords[same].name) same++;
    for (const e of this.#items.splice(same)) e.remove();
    if (!same) this.row.replaceChildren();
    for (const c of all.slice(same)) { const e = el('div', 'chord near'); e.append(...(c.parts ? chordNodes(c.parts, 'drawn') : [c.name])); e.setAttribute('role', 'button'); e.setAttribute('aria-label', c.name); e.dataset.sec = String(c.startSec); this.#items.push(e); this.row.append(e); }
    this.#chords = all; if (this.#at >= same) this.#at = -1;
  }

  #mark(i: number, on: boolean): void {
    const e = this.#items[i]; if (!e) return;
    e.className = on ? 'chord now' : 'chord near'; e.style.fontSize = '';
    if (!on) { e.removeAttribute('aria-current'); return; }
    e.setAttribute('aria-current', 'true');
    const { large, widest } = this.sizes; if (e.offsetWidth > widest) e.style.fontSize = `${Math.floor((large * widest) / e.offsetWidth)}px`;
  }
  #firstSeen(): { item: HTMLElement; left: number } | null { const x = this.row.scrollLeft, item = this.#items.find((e) => e.offsetLeft + e.offsetWidth > x); return item ? { item, left: item.offsetLeft } : null; }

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
