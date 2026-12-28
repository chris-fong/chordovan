import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { barStrip } from '../../src/extension/barStrip.ts';

const four: BeatInBar[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.5, bar: 1 + Math.floor(i / 4), at: i % 4, beats: 4, unit: 4 }));
test('chords sit where they fall, not on the nearest beat', () => { const s = barStrip(four, [2, 2.25, 2.6, 5], 2.8)!; expect(s.marks.map((m) => +m.toFixed(3))).toEqual([0, 0.125, 0.3]); expect(s.head).toBeCloseTo(0.4); expect(s.ticks.map((t) => t.kind)).toEqual(['first', 'beat', 'beat', 'beat']); });
test('6/8 has two beats of three', () => { const s = barStrip([{ t: 0, bar: 1, at: 0, beats: 6, unit: 8 }, { t: 0.9, bar: 1, at: 1, beats: 6, unit: 8 }], [0.6], 0.45)!; expect(s.ticks.map((t) => t.kind).join(' ')).toBe('first minor minor beat minor minor'); expect(s.marks[0]).toBeCloseTo(1 / 3); expect(s.head).toBeCloseTo(0.25); });
test('no beat, no strip', () => { expect(barStrip([], [], 1)).toBeNull(); expect(barStrip(four, [], 20)).toBeNull(); expect(barStrip(four, [], -1)).toBeNull(); });
