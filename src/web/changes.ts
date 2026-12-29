import { formatKey } from '../analysis/keyTracker.ts';
import { transposeKey } from '../analysis/transpose.ts';
import type { Measure } from '../extension/chartLayout.ts';
import type { WholeSong } from '../extension/messages.ts';

type Reading = WholeSong['readings'][number];
/** A tempo reading wavers by a beat or so; less than this is no change. */
const SAME_BPM = 2, NEAR_S = 0.3;

const tempo = (r: Reading): string => (r.bpm === null ? '' : `${r.meter?.unit === 8 && r.meter.beats % 3 === 0 ? '♩. ' : ''}${Math.round(r.bpm)} BPM`);
const metre = (r: Reading): string => (r.meter ? `${r.meter.beats}/${r.meter.unit}` : '');
const keyOf = (r: Reading, semitones: number): string => (r.key ? formatKey(transposeKey(r.key, semitones)) : '');
export const facts = (r: Reading, semitones: number): string => [keyOf(r, semitones), tempo(r), metre(r)].filter(Boolean).join(' · ');

/** What to write above which bars, by bar number: everything at the start, then only what is new. */
export function markChanges(measures: Measure[], readings: Reading[], semitones: number): Map<number, string> {
  const out = new Map<number, string>();
  let was: Reading | null = null;
  for (const m of measures) {
    const r = readings.findLast((q) => q.t <= m.start + NEAR_S) ?? readings[0];
    if (!r) break;
    const text: string = was === null ? facts(r, semitones) : [
      keyOf(r, semitones) !== keyOf(was, semitones) && keyOf(r, semitones), r.bpm !== null && Math.abs(r.bpm - (was.bpm ?? Infinity)) >= SAME_BPM && tempo(r), metre(r) !== metre(was) && metre(r),
    ].filter(Boolean).join(' · ');
    if (text) out.set(m.bar, text);
    // a slow drift adds up: compare with what was last written
    was = text || was === null ? { ...r, bpm: text.includes('BPM') || was === null ? r.bpm : was.bpm } : { ...r, bpm: was.bpm };
  }
  return out;
}
