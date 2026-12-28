import type { ChordEvent } from '../analysis/engine.ts';
import type { KeyReading } from '../analysis/keyTracker.ts';
import { chordParts, formatChord, numberParts, simple } from '../analysis/names.ts';
import { spellingKey, transposeChord, transposeKey } from '../analysis/transpose.ts';
import type { ChordLabel, ChordParts, Key } from '../analysis/types.ts';

/** A chord ready to show. `parts` is null for N.C. */
export interface ChordView { id: number; startSec: number; name: string; parts: ChordParts | null }
export interface Moment { previous: ChordView | null; current: ChordView | null; next: ChordView | null; after: ChordView | null }

const KEEP = 400, SETTLE_S = 0.7;
/** The same chord, give or take a 7th or an added note. */
const akin = (a: ChordLabel | null, b: ChordLabel | null): boolean => !!a && !!b && a.root === b.root && a.bass === b.bass && /^m(?!aj)/.test(a.quality) === /^m(?!aj)/.test(b.quality);

/** Every chord known so far, and what to show at any moment. Moves and spells chords for the chosen key. */
export class Timeline {
  #epoch = 0;
  #events: ChordEvent[] = [];
  #key: KeyReading | null = null;
  #transpose = 0;
  #detailed = false;
  #numbers = false;
  #keys: { t: number; key: KeyReading | null }[] = [];       // where the whole song is known: its keys, one after another
  #views: ChordView[] | null = null;

  get size(): number { return this.#events.length; }
  get key(): KeyReading | null { return this.#key && transposeKey(this.#key, this.#transpose); }
  set key(k: KeyReading | null) { if (JSON.stringify(k) !== JSON.stringify(this.#key)) { this.#key = k; this.#views = null; } }
  /** Takes the latest reading of the key. Doubt about it does not take away what was known. */
  hearKey(k: KeyReading | null): void { if (k && !(k.key === null && k.signature === this.#key?.signature)) this.key = k; }
  set transpose(n: number) { this.#transpose = n; this.#views = null; }

  /** Dmaj9, or just D. */
  set detailed(on: boolean) { this.#detailed = on; this.#views = null; }
  /** Numbers in the key instead of letters, once the key is known. */
  set numbers(on: boolean) { this.#numbers = on; this.#views = null; }
  /** Every key of a song read whole, so that each chord is written in its own. */
  set keys(list: { t: number; key: KeyReading | null }[]) { this.#keys = list; this.#views = null; }

  /** Forgets everything; from now on only news of this stretch of audio counts. */
  reset(epoch: number): void { this.#epoch = epoch; this.#events = []; this.#key = null; this.#keys = []; this.#views = null; }

  add(epoch: number, events: ChordEvent[]): void {
    if (epoch !== this.#epoch || !events.length) return;
    for (const e of events) {
      const at = this.#events.findIndex((q) => q.id === e.id);
      if (at < 0) this.#events.push(e); else this.#events[at] = e;
    }
    if (this.#events.length > KEEP) this.#events.splice(0, this.#events.length - KEEP);
    this.#views = null;
  }

  /** Takes the whole list of chords, in place of what was there. */
  replace(epoch: number, events: ChordEvent[]): void { if (epoch === this.#epoch) { this.#events = events; this.#views = null; } }

  /** All chords as shown: neighbours that read the same are one. */
  get chords(): ChordView[] {
    if (this.#views) return this.#views;
    const usual = spellingKey(this.key), out: ChordView[] = [], merged: ChordEvent[] = [];
    let written: string | null = null;
    const keyAt = (sec: number): Key | null => { const k = this.#keys.findLast((q) => q.key && q.t <= sec + 0.05)?.key; return k ? spellingKey(transposeKey(k, this.#transpose)) : usual; };
    this.#events.forEach((e, i) => {
      const before = merged.at(-1), end = this.#events[i + 1]?.startSec ?? Infinity;
      if (before && akin(before.label, e.label)) {
        if (end - e.startSec < SETTLE_S) return;                                             // a passing 7th: keep the longer name
        if (e.startSec - before.startSec < SETTLE_S) { merged[merged.length - 1] = { ...before, label: e.label }; return; }
      }
      merged.push(e);
    });
    for (const e of merged) {
      const label = transposeChord(e.label && (this.#detailed ? e.label : { ...e.label, quality: simple(e.label.quality) }), this.#transpose), key = keyAt(e.startSec), parts = label && (this.#numbers && key ? numberParts(label, key) : chordParts(label, key));
      const name = parts && this.#numbers && key ? parts.root + (parts.quality && ` ${parts.quality}`) + (parts.bass ? `/${parts.bass}` : '') : formatChord(label, key);
      // told apart by their letters: 1 in the old key and 1 in the new are two chords
      const letters = formatChord(label, key); if (letters === written) continue;
      written = letters; out.push({ id: e.id, startSec: e.startSec, name, parts });
    }
    return (this.#views = out);
  }

  at(sec: number): Moment {
    const all = this.chords, i = all.findLastIndex((c) => c.startSec <= sec);
    if (i < 0) return { previous: null, current: null, next: null, after: null };
    return { previous: all[i - 1] ?? null, current: all[i], next: all[i + 1] ?? null, after: all[i + 2] ?? null };
  }
}
