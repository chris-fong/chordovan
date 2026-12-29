import type { ModelFrames } from '../model/models.ts';

/** A beat elsewhere in the song where the same music is played. */
export interface Twin { beat: number; weight: number }

// Twins are at least four bars of 4/4 away. A stretch counts as the same when the eight beats either side agree on average
const APART = 16, AROUND = 8, ALIKE = 0.8, MOST = 6, SAME_CHORD = 0.5;
const PARTS = 73 + 13;

/**
 * Songs come back to the same verse and chorus. Compares the harmony of every beat with every other, whole bars apart, and
 * finds for each beat the others where not only that beat but all those around it agree. `spans` are the beats as frames.
 *
 * A verse and a chorus can be alike in all but one chord. Where the closest twin confirms the chord of a beat, looser ones
 * that hear another have no say. Where even the closest disagrees, the beat was more likely misheard, and all may correct it.
 */
export function findTwins(spans: [from: number, to: number][], m: ModelFrames, bar: number): Twin[][] {
  const n = spans.length, sound = new Float32Array(n * PARTS), out: Twin[][] = Array.from({ length: n }, () => []);
  spans.forEach(([a, z], i) => {
    const row = sound.subarray(i * PARTS, (i + 1) * PARTS);
    for (let f = a; f < z; f++) { for (let k = 0; k < 73; k++) row[k] += m.triad[f * 73 + k]; for (let k = 0; k < 13; k++) row[73 + k] += m.bass[f * 13 + k]; }
    let length = 0;
    for (let k = 0; k < PARTS; k++) { row[k] = Math.sqrt(row[k]); length += row[k] ** 2; }
    length = Math.sqrt(length) || 1;
    for (let k = 0; k < PARTS; k++) row[k] /= length;
  });
  for (let lag = Math.ceil(APART / bar) * bar; lag < n - AROUND; lag += bar) {
    const sum = new Float64Array(n - lag + 1);
    for (let i = 0; i + lag < n; i++) { let v = 0; for (let k = 0; k < PARTS; k++) v += sound[i * PARTS + k] * sound[(i + lag) * PARTS + k]; sum[i + 1] = sum[i] + v; }
    for (let i = 0; i + lag < n; i++) {
      const a = Math.max(0, i - AROUND), z = Math.min(n - lag, i + AROUND);
      if (z - a < AROUND) continue;
      const alike = (sum[z] - sum[a]) / (z - a);
      if (alike >= ALIKE) { const weight = (alike - ALIKE) / (1 - ALIKE); out[i].push({ beat: i + lag, weight }); out[i + lag].push({ beat: i, weight }); }
    }
  }
  const triads = (i: number): Float32Array => sound.subarray(i * PARTS, i * PARTS + 73);
  const sameChord = (i: number, j: number): boolean => { const a = triads(i), b = triads(j); let ab = 0, aa = 0, bb = 0; for (let k = 0; k < 73; k++) { ab += a[k] * b[k]; aa += a[k] ** 2; bb += b[k] ** 2; } return ab >= SAME_CHORD * Math.sqrt(aa * bb); };
  return out.map((l, i) => { l.sort((a, b) => b.weight - a.weight); return (l.length && sameChord(i, l[0].beat) ? l.filter((t) => sameChord(i, t.beat)) : l).slice(0, MOST); });
}

const FIRM = 0.3;
/** Lets the twins of every beat have a say in it: rows of `width` log scores, frame by frame at the same place within the beat. */
export function blend(rows: Float32Array, width: number, spans: [from: number, to: number][], twins: Twin[][]): Float32Array {
  const out = rows.slice(), frames = rows.length / width;
  spans.forEach(([a, z], i) => {
    if (!twins[i].length) return;
    const all = 1 + twins[i].reduce((s, t) => s + t.weight, 0), scale = all ** (FIRM - 1);
    for (let f = a; f < z; f++) {
      const at = f * width;
      for (const { beat, weight } of twins[i]) { const [b, y] = spans[beat], g = Math.min(frames - 1, Math.round(b + ((f - a) / (z - a)) * (y - b))) * width; for (let k = 0; k < width; k++) out[at + k] += weight * rows[g + k]; }
      for (let k = 0; k < width; k++) out[at + k] *= scale;
    }
  });
  return out;
}
