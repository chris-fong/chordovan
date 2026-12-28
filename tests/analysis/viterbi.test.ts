import { expect, test } from 'vitest';
import { viterbi } from '../../src/analysis/viterbi.ts';
import { fixture, fixtureIndex } from '../fixtures.ts';

const { scores, path } = fixtureIndex('chroma').viterbi;
const PENALTY = Math.log(0.95) - Math.log(0.05 / 36);

test('matches P6', () => expect([...viterbi((fixture(scores) as Float32Array).map((v) => 20 * v), 37, PENALTY)]).toEqual([...fixture(path)]));
test('a short blip is smoothed away, a real change is kept', () => {
  const s = new Float32Array(60 * 2); for (let t = 0; t < 60; t++) s[t * 2 + (t === 10 || t >= 30 ? 1 : 0)] = 5;
  expect([...viterbi(s, 2, 12)]).toEqual([...Array(30).fill(0), ...Array(30).fill(1)]);
});
test('can be told where to start', () => {
  const s = new Float32Array(20 * 2); for (let t = 0; t < 20; t++) s[t * 2] = 1;
  expect(viterbi(s, 2, 30, 1)[0]).toBe(1); expect(viterbi(s, 2, 5, 1)[19]).toBe(0);
});
test('no frames, no path', () => expect(viterbi(new Float32Array(0), 5, 1).length).toBe(0));
