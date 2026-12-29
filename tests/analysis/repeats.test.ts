import { expect, test } from 'vitest';
import { blend, findTwins } from '../../src/analysis/repeats.ts';
import type { ModelFrames } from '../../src/model/models.ts';

const LEN = 10;
/** One chord a beat, ten frames each. */
const song = (roots: number[]): { m: ModelFrames; spans: [number, number][] } => {
  const frames = roots.length * LEN, triad = new Float32Array(frames * 73).fill(0.002), bass = new Float32Array(frames * 13).fill(0.01);
  roots.forEach((r, i) => { for (let f = i * LEN; f < (i + 1) * LEN; f++) { triad[f * 73 + 1 + r] = 0.9; bass[f * 13 + 1 + r] = 0.9; } });
  return { m: { frames, triad, bass } as ModelFrames, spans: roots.map((_, i) => [i * LEN, (i + 1) * LEN]) };
};
const verse = [0, 0, 5, 5, 7, 7, 9, 9, 0, 2, 4, 5, 7, 5, 4, 2], other = [1, 1, 6, 6, 8, 8, 10, 10, 3, 3, 1, 1, 8, 8, 11, 11];

test('beats find the same place in the other round, and nothing in a part that comes once', () => {
  const { m, spans } = song([...verse, ...other, ...verse]), twins = findTwins(spans, m, 4);
  for (let i = 4; i < 12; i++) expect(twins[i].map((t) => t.beat)).toEqual([i + 32]);
  for (let i = 20; i < 28; i++) expect(twins[i]).toEqual([]);
});
test('a round with one wrong chord still finds its twin, and the blend puts the chord right', () => {
  const wrong = [...verse]; wrong[6] = 3; const { m, spans } = song([...wrong, ...other, ...verse, ...other, ...verse]), twins = findTwins(spans, m, 4);
  expect(twins[6].length).toBe(2);
  const logs = m.triad.map(Math.log), row = blend(logs, 73, spans, twins).subarray(6 * LEN * 73 + 3 * 73, 6 * LEN * 73 + 4 * 73); expect(row.indexOf(Math.max(...row))).toBe(1 + verse[6]);
});
test('without twins nothing changes', () => { const { m, spans } = song(other), rows = m.triad.slice(); expect(blend(rows, 73, spans, spans.map(() => []))).toEqual(rows); });
test('a chorus that only resembles the verse does not overwrite a chord that the closest verse confirms', () => {
  // both stand on the same bass, but the verse has a minor chord there and the chorus a major one
  const chorus = [...verse], one = [...verse, ...other, ...chorus, ...other, ...verse], { m, spans } = song(one), chord = (beat: number, k: number) => { for (let f = beat * LEN; f < (beat + 1) * LEN; f++) { m.triad.fill(0.002, f * 73, (f + 1) * 73); m.triad[f * 73 + 1 + k] = 0.9; } };
  for (const start of [0, 64]) for (const b of [6, 7]) chord(start + b, 12 + verse[b]);
  for (const b of [10, 13]) chord(32 + b, 2);                        // the chorus is also a little less alike elsewhere
  const twins = findTwins(spans, m, 4);
  for (const b of [6, 7]) expect(twins[b].map((t) => t.beat)).toEqual([b + 64]);
  expect(twins[5].map((t) => t.beat)).toEqual([69, 37]);
});
