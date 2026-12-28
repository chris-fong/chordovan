import { STATES } from './chordSpace.ts';
import { TONES } from './slash.ts';

/** Tuned on the first 38 bars of "Kau 1, 2, 3...", checked against Chris's score. */
export const DECODE = { beat: 6, half: 11, off: 20, plain: 14, rename: 20, chordNote: 0.19, near: 0.3, odd: 0.56, reader: 0.5 };
const ON_BEAT_S = 0.06, HALF_FROM_S = 0.5, GAP_S = 2;

/** What each frame costs a bass note, by its distance above the root: nothing for the root, little for notes of the chord. */
const COSTS = STATES.map((s) => Float32Array.from({ length: 12 }, (_, step) => (!s || step === 0 ? 0 : TONES[s.quality].includes(step) ? DECODE.chordNote : step === 2 || step >= 10 ? DECODE.near : DECODE.odd)));

/** State 0 is no chord; after it every chord with every bass. */
export const splitState = (state: number): { chord: number; bass: number } => (state === 0 ? { chord: 0, bass: -1 } : { chord: 1 + Math.floor((state - 1) / 12), bass: (state - 1) % 12 });

/** Cost of changing chord in each frame. Changes may fall anywhere, but need less proof on a beat, and half way between slow beats. */
export function changeCosts(times: ArrayLike<number>, beats: number[]): Float32Array {
  const out = new Float32Array(times.length);
  let i = 0;
  for (let f = 0; f < out.length; f++) {
    const t = times[f];
    while (i + 1 < beats.length && beats[i + 1] <= t) i++;
    const before = beats[i], after = beats[i + 1], step = after - before;
    if (before === undefined || t < before - GAP_S || t > (after ?? before) + GAP_S || step > GAP_S) { out[f] = DECODE.plain; continue; }
    if (Math.abs(t - before) <= ON_BEAT_S || Math.abs((after ?? Infinity) - t) <= ON_BEAT_S) out[f] = DECODE.beat;
    else out[f] = step >= HALF_FROM_S && Math.abs(t - before - step / 2) <= ON_BEAT_S ? DECODE.half : DECODE.off;
  }
  return out;
}

/**
 * Reads chord and bass together: the best path through every chord over every bass. `chords` has a row of STATES.length
 * log scores a frame, `basses` a row of 12. Renaming a chord on the same root and bass always needs full proof.
 */
export function decodeChords(chords: Float32Array, basses: Float32Array, costs: Float32Array, firstState?: number): Int32Array {
  const k = STATES.length, kinds = (k - 1) / 12, size = 1 + (k - 1) * 12, frames = costs.length, path = new Int32Array(frames), back = new Int32Array(frames * size);
  if (!frames) return path;
  let delta = new Float64Array(size).fill(-1e12), next = new Float64Array(size);
  const score = (f: number, state: number): number => {
    if (state === 0) return chords[f * k] + top(f);
    const chord = 1 + Math.floor((state - 1) / 12), bass = (state - 1) % 12;
    return chords[f * k + chord] + basses[f * 12 + bass] - COSTS[chord][(bass - ((chord - 1) % 12) + 12) % 12];
  };
  // no chord is judged against the best bass, so that it neither gains nor loses by having none
  const top = (f: number): number => { let m = -Infinity; for (let b = 0; b < 12; b++) m = Math.max(m, basses[f * 12 + b]); return m; };
  for (let s = 0; s < size; s++) if (firstState === undefined || s === firstState) delta[s] = score(0, s);
  const best = (d: Float64Array): number => { let b = 0; for (let s = 1; s < size; s++) if (d[s] > d[b]) b = s; return b; };
  const kin = new Int32Array(144);                                    // best state on each root and bass
  for (let f = 1; f < frames; f++) {
    const from = best(delta), jump = delta[from] - costs[f];
    for (let g = 0; g < 144; g++) { let b = 1 + g; for (let q = 1; q < kinds; q++) { const s = 1 + q * 144 + g; if (delta[s] > delta[b]) b = s; } kin[g] = b; }
    next[0] = Math.max(delta[0], jump) + score(f, 0); back[f * size] = delta[0] >= jump ? 0 : from;
    const kinOfTop = from > 0 ? (from - 1) % 144 : -1;
    for (let s = 1; s < size; s++) {
      const g = (s - 1) % 144, renamed = delta[kin[g]] - Math.max(DECODE.rename, costs[f]);
      let v = delta[s], b = s;
      if (renamed > v) { v = renamed; b = kin[g]; }
      if (g !== kinOfTop && jump > v) { v = jump; b = from; }
      next[s] = v + score(f, s); back[f * size + s] = b;
    }
    [delta, next] = [next, delta];
  }
  path[frames - 1] = best(delta);
  for (let f = frames - 1; f > 0; f--) path[f - 1] = back[f * size + path[f]];
  return path;
}
