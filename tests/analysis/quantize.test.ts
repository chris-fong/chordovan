import { expect, test } from 'vitest';
import { quantize } from '../../src/analysis/quantize.ts';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { random } from '../fixtures.ts';

const beats = (bpm: number, n = 40, count = 4, unit: 4 | 8 = 4): BeatInBar[] => Array.from({ length: n }, (_, i) => ({ t: 1 + (i * 60) / bpm, bar: 1 + Math.floor(i / count), at: i % count, beats: unit === 8 && count < 5 ? count * 3 : count, unit }));
const at = (list: number[], b: BeatInBar[]) => quantize(list.map((startSec, i) => ({ startSec, name: String(i) })), b).map((c) => +c.startSec.toFixed(3));

test('nothing falls between sixteenths, whatever the tempo', () => {
  const r = random(3);
  for (const bpm of [70, 100, 160]) { const b = beats(bpm), step = 15 / bpm; for (const t of at(Array.from({ length: 60 }, (_, i) => 1.2 + i * 0.21 + 0.09 * r()), b)) expect(Math.abs((t - 1) / step - Math.round((t - 1) / step)), `${t}`).toBeLessThan(0.02); }
});
test('changes on the beat stay on the beat though they are read up to 80 ms off, even at 160', () => {
  const b = beats(160), off = [0.02, -0.08, 0.07, -0.05, 0.08, -0.03]; expect(at(off.map((o, i) => b[4 * i + 4].t + o), b)).toEqual(off.map((_, i) => +b[4 * i + 4].t.toFixed(3)));
});
test('an eighth stays an eighth, and at a slow tempo a sixteenth stays a sixteenth', () => {
  expect(at([1 + 0.375 / 2 + 0.02], beats(160))).toEqual([1.188]); expect(at([1 + 0.2 + 0.02, 1 + 0.8 + 0.6 - 0.02], beats(75))).toEqual([1.2, 2.4]);
});
test('of two chords on one place the longer stays', () => { const b = beats(120), q = quantize([{ startSec: 1, n: 'A' }, { startSec: 2.97, n: 'passing' }, { startSec: 3.03, n: 'B' }, { startSec: 5, n: 'C' }], b); expect(q.map((c) => [c.n, +c.startSec.toFixed(2)])).toEqual([['A', 1], ['B', 3], ['C', 5]]); });
test('6/8 is cut into eighths and sixteenths of its own', () => { const b = beats(60, 20, 2, 8); expect(b[0]).toMatchObject({ beats: 6, unit: 8 }); expect(at([1 + 1 / 3 + 0.03, 2 + 2 / 3 - 0.03], b)).toEqual([1.333, 2.667]); });
test('away from any beat a chord keeps its time', () => { expect(at([0.05, 60], beats(120, 8))).toEqual([0.05, 60]); expect(at([3.3], [])).toEqual([3.3]); });
