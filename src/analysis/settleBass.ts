import type { ChordEvent } from './engine.ts';
import { renameByBass } from './slash.ts';
import type { ChordLabel } from './types.ts';

/** Measured against Chris's score of "Kau 1, 2, 3...": slash chords found 43 -> 48%, false ones 4 -> 2%. */
const FIRST = 2, ROOT = 1.3, OWN_NAME_S = 1.5;
const isMinor = (l: ChordLabel): boolean => /^(m(?!aj)|dim)/.test(l.quality);
const sameChord = (a: ChordLabel | null, b: ChordLabel | null): boolean => !!a && !!b && a.root === b.root && isMinor(a) === isMinor(b);

/**
 * Bass players move about under a chord, so its bass is put to a vote: every note counts for as long as it lasts, the one
 * the chord starts on counts double, and the root a little extra. A bass that stays for a second and a half keeps its own
 * name. `held` gives the bass of chords already heard, by the id of their first event: those are not renamed any more.
 */
export function settleBass(events: ChordEvent[], knownUntil: number, held?: ReadonlyMap<number, number>): ChordEvent[] {
  const out: ChordEvent[] = [];
  for (let i = 0; i < events.length; ) {
    const first = events[i], label = first.label;
    let end = i + 1;
    while (end < events.length && sameChord(label, events[end].label)) end++;
    if (!label || end === i + 1) { out.push(first); i = end; continue; }
    const votes = new Map<number, number>(), lasts = (k: number): number => Math.max(0, (events[k + 1]?.startSec ?? Math.max(knownUntil, events[k].startSec)) - events[k].startSec);
    for (let k = i; k < end; k++) { const { bass, root } = events[k].label!; votes.set(bass, (votes.get(bass) ?? 0) + lasts(k) * (k === i ? FIRST : 1) * (bass === root ? ROOT : 1)); }
    const chosen = held?.get(first.id) ?? [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    let said: number | null = null;
    for (let k = i; k < end; k++) {
      const e = events[k], bass = lasts(k) >= OWN_NAME_S && !(k === i && held?.has(first.id)) ? e.label!.bass : chosen;
      if (bass !== said) out.push(bass === e.label!.bass ? e : { ...e, label: renameByBass({ ...e.label!, bass }) });
      said = bass;
    }
    i = end;
  }
  return out;
}
