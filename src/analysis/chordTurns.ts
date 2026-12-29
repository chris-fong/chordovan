import { NoteLevels } from './bassMeter.ts';
import type { Twin } from './repeats.ts';

const SR = 22050, RATE = 4410, LOWEST = 48, HIGHEST = 83;                      // C3 to B5
/** Each part lasts at least two beats. Before, the major third is clearly louder; after, the minor one is. */
const STAYS = 2, MAJOR_DB = -4, MINOR_DB = 0, SILENT_DB = -85, HINT = -2.5, CLEAR_DB = 4, NOT_BEFORE_DB = 3;

const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

/** For every beat of a chord, by how many dB one pitch class is louder than another, for each pair. Null in silence. */
function compare(x: Float32Array, start: number, beats: [from: number, to: number][], pairs: [a: number, b: number][], cents: number): number[][] | null {
  const from = Math.max(0, Math.round((beats[0][0] - start - 0.1) * SR)), levels = new NoteLevels(x.subarray(from, Math.round((beats.at(-1)![1] - start + 0.4) * SR)), cents, RATE, LOWEST, HIGHEST), origin = start + from / SR;
  let silent = true;
  const out = beats.map(([a, z]) => {
    const of = levels.between(a - origin, z - origin), level = (pitch: number): number => { let sum = 0, n = 0; for (let m = LOWEST; m <= HIGHEST; m++) if (m % 12 === pitch % 12) { sum += 10 ** (of(m) / 10); n++; } return 10 * Math.log10(sum / n); };
    return pairs.map(([p, q]) => { const one = level(p), two = level(q); if (Math.max(one, two) > SILENT_DB) silent = false; return one - two; });
  });
  return silent ? null : out;
}

/**
 * The beat on which a major chord turns minor, as in D, Dm, A, or null. The model follows the chord that was there and
 * misses it, but the two thirds can be measured in the sound. Only to be asked where the chord a fourth below comes next:
 * that is where songs do this, and only together with a hint of the model: over a busy band the measurement alone finds it in
 * places where nobody plays it. `beats` are the beats of the chord in seconds of the song, `x` is the song from `start` on.
 */
export function turnsMinor(x: Float32Array, start: number, root: number, beats: [from: number, to: number][], cents = 0): number | null {
  if (beats.length < 2 * STAYS) return null;
  const minor = compare(x, start, beats, [[root + 3, root + 4]], cents)?.map((v) => v[0]);
  if (!minor) return null;
  let best = 0, found: number | null = null;
  for (let k = STAYS; k <= beats.length - STAYS; k++) {
    const before = mean(minor.slice(0, k)), after = mean(minor.slice(k));
    if (before < MAJOR_DB && after > MINOR_DB && after - before > best) { best = after - before; found = k; }
  }
  return found;
}

/**
 * The beat on which a major chord becomes an 11th, as in A, A11, D, or null: from there on both the fourth covers the third
 * and the minor seventh the major one, on every beat. Measured, as the model keeps calling it A. In five songs with 291 long
 * major chords this comes up once, where it is on the sheet; under drums and voices the notes cannot be told apart.
 */
export function turnsEleventh(x: Float32Array, start: number, root: number, beats: [from: number, to: number][], cents = 0): number | null {
  if (beats.length < 2 * STAYS) return null;
  const rows = compare(x, start, beats, [[root + 10, root + 11], [root + 5, root + 4]], cents);
  if (!rows) return null;
  let k = rows.length;
  while (k > 0 && rows[k - 1].every((v) => v > CLEAR_DB)) k--;
  return k >= STAYS && rows.length - k >= STAYS && mean(rows.slice(0, k).map((v) => v[1])) < NOT_BEFORE_DB ? k : null;
}

/** Whether the model hears more than a trace of the minor chord in these beats and their other rounds, against the major one. */
export function hintsMinor(root: number, beats: number[], { triad, spans, twins }: { triad: Float32Array; spans: [from: number, to: number][]; twins: Twin[][] }): boolean {
  let major = 1e-3, minor = 1e-3;
  const add = ([a, z]: [number, number], weight: number): void => { for (let f = a; f < z; f++) { major += (weight * triad[f * 73 + 1 + root]) / (z - a); minor += (weight * triad[f * 73 + 13 + root]) / (z - a); } };
  for (const b of beats) { add(spans[b], 1); for (const t of twins[b]) add(spans[t.beat], t.weight); }
  return Math.log(minor / major) > HINT;
}
