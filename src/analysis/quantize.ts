import type { BeatInBar } from './rhythm.ts';

/**
 * Chord changes are read to within about 45 ms, which at a quick tempo is half a sixteenth, so rounding each to the nearest
 * one would scatter them. Every place is weighed instead: how far off it is, against how rare changes are there. PRIOR is
 * what an eighth and a sixteenth cost over a beat; costs are log odds.
 */
const SPREAD_S = 0.045, PRIOR = { eighth: 2, sixteenth: 4 }, REACH = 1.6;

const isCompound = (b: BeatInBar): boolean => b.unit === 8 && b.beats % 3 === 0 && b.beats > 3;
/** Places inside one beat, as parts of it, with their cost. A beat is a quarter, an eighth in 5/8 and 7/8, or three eighths. */
function places(b: BeatInBar): [part: number, cost: number][] {
  if (isCompound(b)) return Array.from({ length: 6 }, (_, k): [number, number] => [k / 6, k === 0 ? 0 : k % 2 ? PRIOR.sixteenth : PRIOR.eighth]);
  if (b.unit === 8) return [[0, 0], [1 / 2, PRIOR.sixteenth]];
  return [[0, 0], [1 / 4, PRIOR.sixteenth], [1 / 2, PRIOR.eighth], [3 / 4, PRIOR.sixteenth]];
}

/**
 * Moves every chord to a sixteenth, an eighth or a beat. Of two that land on the same place the longer one stays, so nothing
 * is shorter than a sixteenth. Chords away from any beat keep their time.
 */
export function quantize<C extends { startSec: number }>(chords: C[], beats: BeatInBar[]): C[] {
  const lengthAt = (i: number): number => { const next = beats[i + 1]?.t - beats[i].t, before = beats[i].t - beats[i - 1]?.t; return next || before || 0; };
  const out: { c: C; lasts: number }[] = [];
  let i = 0;
  chords.forEach((c, k) => {
    const t = c.startSec, lasts = (chords[k + 1]?.startSec ?? Infinity) - t;
    while (i + 1 < beats.length && beats[i + 1].t <= t) i++;
    let best = Infinity, at = t;
    for (let j = Math.max(0, i - 1); j <= Math.min(beats.length - 1, i + 1); j++) {
      const length = lengthAt(j);
      if (!length || Math.abs(t - beats[j].t) > REACH * length) continue;
      for (const [part, prior] of places(beats[j])) { const p = beats[j].t + part * length, cost = ((t - p) / SPREAD_S) ** 2 / 2 + prior; if (cost < best) { best = cost; at = p; } }
    }
    const last = out.at(-1);
    if (last && at <= last.c.startSec + 1e-3) { if (lasts > last.lasts) out[out.length - 1] = { c: { ...c, startSec: last.c.startSec }, lasts }; return; }
    out.push({ c: at === t ? c : { ...c, startSec: at }, lasts });
  });
  return out.map((o) => o.c);
}
