import type { ChordEvent } from '../analysis/engine.ts';
import type { KeyReading } from '../analysis/keyTracker.ts';
import { chordParts, formatChord, toStandard } from '../analysis/names.ts';
import { spellingKey, transposeChord, transposeKey } from '../analysis/transpose.ts';
import type { ChordParts } from '../analysis/types.ts';

/** A chord ready to show. `parts` is null for N.C. */
export interface ChordView { id: number; startSec: number; name: string; parts: ChordParts | null }
export interface Moment { previous: ChordView | null; current: ChordView | null; next: ChordView | null; after: ChordView | null }

const KEEP = 400;

/** Every chord known so far, and what to show at any moment. Moves and spells chords for the chosen key. */
export class Timeline {
  #epoch = 0;
  #events: ChordEvent[] = [];
  #key: KeyReading | null = null;
  #transpose = 0;
  #views: ChordView[] | null = null;

  get size(): number { return this.#events.length; }
  get key(): KeyReading | null { return this.#key && transposeKey(this.#key, this.#transpose); }
  set key(k: KeyReading | null) { if (JSON.stringify(k) !== JSON.stringify(this.#key)) { this.#key = k; this.#views = null; } }
  set transpose(n: number) { this.#transpose = n; this.#views = null; }

  /** Forgets everything; from now on only news of this stretch of audio counts. */
  reset(epoch: number): void { this.#epoch = epoch; this.#events = []; this.#key = null; this.#views = null; }

  add(epoch: number, events: ChordEvent[]): void {
    if (epoch !== this.#epoch || !events.length) return;
    for (const e of events) {
      const at = this.#events.findIndex((q) => q.id === e.id);
      if (at < 0) this.#events.push(e); else this.#events[at] = e;
    }
    if (this.#events.length > KEEP) this.#events.splice(0, this.#events.length - KEEP);
    this.#views = null;
  }

  /** All chords as shown: neighbours that read the same are one. */
  get chords(): ChordView[] {
    if (this.#views) return this.#views;
    const key = spellingKey(this.key), out: ChordView[] = [];
    for (const e of this.#events) {
      const label = transposeChord(e.label && { ...e.label, quality: toStandard(e.label.quality) }, this.#transpose), name = formatChord(label, key);
      if (name !== out.at(-1)?.name) out.push({ id: e.id, startSec: e.startSec, name, parts: label && chordParts(label, key) });
    }
    return (this.#views = out);
  }

  at(sec: number): Moment {
    const all = this.chords, i = all.findLastIndex((c) => c.startSec <= sec);
    if (i < 0) return { previous: null, current: null, next: null, after: null };
    return { previous: all[i - 1] ?? null, current: all[i], next: all[i + 1] ?? null, after: all[i + 2] ?? null };
  }
}
