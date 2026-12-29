import type { BeatInBar } from '../analysis/rhythm.ts';

export interface ChartChord { id: number; startSec: number; name: string }
/** `at` is when this writing of the chord is reached; `again` marks one carried over from an earlier line and written once more. */
export type Slot<C extends ChartChord = ChartChord> = ({ kind: 'chord'; at: number; again?: boolean } & C) | { kind: 'hold' } | { kind: 'blank' };
/** One beat. `lines` drawn above it: 1 for eighths, 2 for sixteenths. */
export interface Cell<C extends ChartChord = ChartChord> { lines: 0 | 1 | 2; slots: Slot<C>[]; /** When the beat falls, once it is known. */ t?: number }
export interface Measure<C extends ChartChord = ChartChord> { bar: number; line: number; start: number; cells: Cell<C>[] }

const BARS_A_LINE = 2, LINES = 3, ON_BEAT = 0.12, HALF = [0.38, 0.7] as const;
const isCompound = (b: BeatInBar): boolean => b.unit === 8 && b.beats % 3 === 0 && b.beats > 3;
const lineOf = (bar: number, bars: number): number => Math.floor((bar - 1) / bars) + 1;        // a pickup, bar 0, has a line to itself

/**
 * Lays chords out in bars, as in number notation with chords for notes: a dot is a held beat, and a line above joins what
 * falls inside one beat. Places are written to the nearest half or quarter of a beat; exact times are untouched. `whole`
 * lays out every bar there is; otherwise only the lines around the moment being heard. `bars` is how many a line holds.
 */
export function layoutChart<C extends ChartChord>(beats: BeatInBar[], chords: C[], heardSec: number, knownUntil: number, whole = false, bars = BARS_A_LINE): Measure<C>[] {
  const now = beats.findLastIndex((b) => b.t <= heardSec + 0.05), last = beats.at(-1);
  if (!last || (!whole && heardSec - last.t > 3)) return [];
  const topLine = Math.max(lineOf(beats[0].bar, bars), lineOf(beats[Math.max(0, now)].bar, bars) - 1), out: Measure<C>[] = [];
  for (let i = 0; i < beats.length; ) {
    const first = beats[i], bar = beatsOf(beats, i);
    const line = lineOf(first.bar, bars), from = i;
    i += bar.length;
    if (!whole && (line < topLine || line >= topLine + LINES)) continue;
    const compound = isCompound(first), full = compound ? first.beats / 3 : first.beats, cells = bar.map((_, k) => cellAt(beats, from + k, chords, knownUntil, compound));
    if (i >= beats.length) while (cells.length < full - first.at) cells.push(blank(compound));          // the bar being heard now
    out.push({ bar: first.bar, line, start: first.t, cells });
  }
  restate(out, chords);
  return out;
}

/** The beats of the bar that starts at beat `i`. */
function beatsOf(beats: BeatInBar[], i: number): BeatInBar[] { let z = i; while (z < beats.length && beats[z].bar === beats[i].bar) z++; return beats.slice(i, z); }

const blank = <C extends ChartChord>(compound: boolean): Cell<C> => ({ lines: compound ? 1 : 0, slots: Array.from({ length: compound ? 3 : 1 }, () => ({ kind: 'blank' })) });

function cellAt<C extends ChartChord>(beats: BeatInBar[], i: number, chords: C[], knownUntil: number, compound: boolean): Cell<C> {
  const start = beats[i].t, before = i > 0 ? start - beats[i - 1].t : 0, length = i + 1 < beats.length ? beats[i + 1].t - start : before || 0.5;
  // a chord a hair before the beat belongs to the beat
  const inside = chords.filter((c) => c.startSec >= start - ON_BEAT * (before || length) && c.startSec < start + length * (1 - ON_BEAT)).map((c) => ({ c, at: Math.max(0, (c.startSec - start) / length) }));
  const slots = (n: number, place: (at: number) => number): Slot<C>[] => {
    const s: Slot<C>[] = Array.from({ length: n }, (_, k) => ({ kind: start + (k * length) / n < knownUntil ? 'hold' : 'blank' }));
    for (const { c, at } of inside) s[Math.min(n - 1, place(at))] = { kind: 'chord', at: c.startSec, ...c };
    return s;
  };
  if (compound) return { t: start, lines: 1, slots: slots(3, (at) => Math.round(at * 3)) };
  if (inside.every(({ at }) => at < ON_BEAT)) return { t: start, lines: 0, slots: slots(1, () => 0) };
  if (inside.every(({ at }) => at < ON_BEAT || (at >= HALF[0] && at <= HALF[1]))) return { t: start, lines: 1, slots: slots(2, (at) => (at < ON_BEAT ? 0 : 1)) };
  return { t: start, lines: 2, slots: slots(4, (at) => Math.round(at * 4)) };
}

/** Writes a held chord again where a line begins, so a long chord never leaves a line of dots. */
function restate<C extends ChartChord>(measures: Measure<C>[], chords: C[]): void {
  measures.forEach((m, k) => {
    const slot = m.cells[0]?.slots[0];
    if (slot?.kind !== 'hold' || (k > 0 && measures[k - 1].line === m.line)) return;
    const held = chords.findLast((c) => c.startSec <= m.start);
    if (held) m.cells[0].slots[0] = { kind: 'chord', at: m.start, again: true, ...held };
  });
}
