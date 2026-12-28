import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { countIn } from '../../src/extension/countIn.ts';
import { DEFAULTS, readSettings } from '../../src/extension/settings.ts';

const song = (start: number, step: number, count = 4, first = 0, unit: 4 | 8 = 4): BeatInBar[] => Array.from({ length: 40 }, (_, i) => ({ t: start + i * step, bar: 1 + Math.floor((i + first) / count), at: (i + first) % count, beats: unit === 8 ? count * 3 : count, unit }));
test('four beats at the song\'s tempo, accented where its bars begin', () => expect(countIn(song(2, 0.5), 2, 4)).toEqual({ from: 2, lengthS: 2, clicks: [{ before: 2, first: true }, { before: 1.5, first: false }, { before: 1, first: false }, { before: 0.5, first: false }, { before: 0, first: true }] }));
test('it ends on the very beat chosen, and the accent stays on beat 1', () => {
  const c = countIn(song(2, 0.5), 5.1, 6)!; expect(c.from).toBe(5); expect(c.clicks.map((k) => k.first)).toEqual([true, false, false, false, true, false, false]);      // beat 3; six before it is a beat 1
  expect(countIn(song(2, 0.5), 5, 1)!.clicks).toEqual([{ before: 0.5, first: false }, { before: 0, first: false }]);
});
test('before the first beat the count is run backwards, so beat 1 stays beat 1', () => {
  const c = countIn(song(1.4, 0.4), 0, 4)!; expect(c.from).toBeCloseTo(0.2, 5); expect(c.clicks.map((k) => k.first)).toEqual([false, false, false, true, false]);      // three beats before a beat 1
  expect(countIn(song(1.4, 0.4), 1.3, 1)!.from).toBeCloseTo(1.4, 5);
});
test('a pickup counts to its own place in the bar', () => { const c = countIn(song(1, 0.5, 4, 3), 0.9, 4)!; expect(c.from).toBe(1); expect(c.clicks.map((k) => k.first)).toEqual([false, true, false, false, false]); });
test('in 7/4 the accent comes every seven, in 6/8 every two', () => { expect(countIn(song(2, 0.5, 7), 2, 8)!.clicks.map((k) => k.first).indexOf(true)).toBe(1); expect(countIn(song(2, 0.5, 2, 0, 8), 2, 4)!.clicks.map((k) => k.first)).toEqual([true, false, true, false, true]); });
test('no count without beats or when it is off', () => { expect(countIn([], 0, 1)).toBeNull(); expect(countIn(song(2, 0.5), 2, 0)).toBeNull(); });
test('settings: chords simple, numbers and metronome off, and nonsense is ignored', () => {
  expect(readSettings(undefined)).toEqual(DEFAULTS); expect(DEFAULTS).toMatchObject({ metronome: false, countIn: 0, detailed: false, numbers: false });
  expect(readSettings({ volume: 7, countIn: 17, numbers: true, detailed: 1 })).toEqual({ ...DEFAULTS, numbers: true });
});
