import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { layoutChart } from '../../src/extension/chartLayout.ts';
import { chartText } from '../../src/web/chartText.ts';
import { markChanges } from '../../src/web/changes.ts';

const beats = (n: number, per = 4): BeatInBar[] => Array.from({ length: n }, (_, i) => ({ t: i * 0.5, bar: 1 + Math.floor(i / per), at: i % per, beats: per, unit: 4 }));
const chord = (id: number, startSec: number, name: string) => ({ id, startSec, name, parts: null });
const measures = layoutChart(beats(24), [chord(1, 0, 'A'), chord(2, 1, 'E/G♯'), chord(3, 2, 'F♯m7'), chord(4, 2.75, 'D')], -1, 12, true, 4);

test('four bars a line', () => expect(measures.map((m) => m.line)).toEqual([1, 1, 1, 1, 2, 2]));
test('as text, bars in line with one another', () => expect(chartText('My song', 'A major, 3♯ · 120 BPM · 4/4', measures)).toBe([
  'My song', 'A major, 3♯ · 120 BPM · 4/4', '',
  '| A . E/G♯ . | F♯m7 [. D] . . | . . . . | . . . . |',
  '| D . . .    | . . . .        |', ''].join('\n')));
test('a line for a pickup', () => { const b = beats(9).map((q) => ({ ...q, bar: q.bar - 1 })); expect(layoutChart(b, [chord(1, 0, 'A')], -1, 9, true, 4).map((m) => m.line)).toEqual([0, 1, 1]); });

const key = (tonic: number) => ({ signature: tonic, key: { tonic, mode: 'major' as const } });
test('key, tempo and time signature are written where they change, on the bar they change in', () => {
  const marks = markChanges(measures, [{ t: 0, key: key(9), bpm: 120, meter: { beats: 4, unit: 4 } }, { t: 1.9, key: key(9), bpm: 120.6, meter: { beats: 4, unit: 4 } }, { t: 4.1, key: key(9), bpm: 120, meter: { beats: 7, unit: 4 } }, { t: 8, key: key(11), bpm: 90, meter: { beats: 7, unit: 4 } }], 0);
  expect([...marks]).toEqual([[1, 'A major, 3♯ · 120 BPM · 4/4'], [3, '7/4'], [5, 'B major, 5♯ · 90 BPM']]);
});
test('the key moves with the chords', () => expect([...markChanges(measures, [{ t: 0, key: key(9), bpm: null, meter: null }], -2)][0][1]).toMatch(/^G major, 1♯$/));
