import type { Twin } from './repeats.ts';

/**
 * How far the third may stay behind the root, as the log of their ratio. On "Kau 1, 2, 3..." chords with the third in the
 * bass lie above -0.94 and all others below -1.60; every limit between gives the same result: 54 -> 75% of slash chords
 * found, false ones still 1%.
 */
const BEHIND = -1.25;
/** From this many beats on, the last beat does not count: there the bass is often on its way to the next chord. */
const WALKS_FROM = 2;

export interface HeardBass { /** 13 a frame: none, then C to B. */ bass: Float32Array; /** The beats as frames. */ spans: [from: number, to: number][]; twins: Twin[][] }

/**
 * Whether a major chord stands on its third, as E/G sharp does. The model prefers the root as bass, most of all under a loud
 * kick drum, but over a chord that really stands on its root it hears next to nothing of the third. So the third need not
 * win: being clearly heard is enough. Every beat of the chord, and of its other rounds in the song, has the same say.
 */
export function thirdInBass(root: number, from: number, to: number, { bass, spans, twins }: HeardBass): boolean {
  const beats = spans.flatMap(([a, z], i) => (Math.min(to, z) - Math.max(from, a) > (z - a) / 2 ? [i] : []));
  if (beats.length >= WALKS_FROM) beats.pop();
  let onThird = 1e-3, onRoot = 1e-3;
  const add = ([a, z]: [number, number], weight: number): void => { for (let f = a; f < z; f++) { onThird += (weight * bass[f * 13 + 1 + ((root + 4) % 12)]) / (z - a); onRoot += (weight * bass[f * 13 + 1 + root]) / (z - a); } };
  if (!beats.length) add([from, to], 1);
  for (const i of beats) { add(spans[i], 1); for (const t of twins[i]) add(spans[t.beat], t.weight); }
  return Math.log(onThird / onRoot) > BEHIND;
}
