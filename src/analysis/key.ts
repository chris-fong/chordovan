import type { Key } from './types.ts';

// Krumhansl-Kessler probe-tone profiles, from the tonic up
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MIN_FIT = 0.6, MIN_LEAD = 0.02;

function correlation(x: ArrayLike<number>, profile: number[], tonic: number): number {
  let mx = 0, mp = 0;
  for (let i = 0; i < 12; i++) { mx += x[i] / 12; mp += profile[i] / 12; }
  let xy = 0, xx = 0, pp = 0;
  for (let i = 0; i < 12; i++) {
    const a = x[(i + tonic) % 12] - mx, b = profile[i] - mp;
    xy += a * b; xx += a * a; pp += b * b;
  }
  return xx > 0 ? xy / Math.sqrt(xx * pp) : 0;
}

/** Fit of each key, -1 to 1: 12 major keys from C, then 12 minor. */
export function keyFits(chromaSum: ArrayLike<number>): Float64Array {
  return Float64Array.from({ length: 24 }, (_, k) => correlation(chromaSum, k < 12 ? MAJOR : MINOR, k % 12));
}

export const keyAt = (k: number): Key => ({ tonic: k % 12, mode: k < 12 ? 'major' : 'minor' });

/** Best key for a summed chroma, or null when nothing fits clearly. */
export function estimateKey(chromaSum: Float32Array): Key | null {
  const fits = keyFits(chromaSum), order = [...fits.keys()].sort((a, b) => fits[b] - fits[a]);
  return fits[order[0]] >= MIN_FIT && fits[order[0]] - fits[order[1]] >= MIN_LEAD ? keyAt(order[0]) : null;
}
