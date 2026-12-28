import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { countIn } from '../../src/extension/countIn.ts';
import { DEFAULTS, readSettings } from '../../src/extension/settings.ts';

const song = (start: number, step: number, count = 4, first = 0, unit: 4 | 8 = 4): BeatInBar[] => Array.from({ length: 40 }, (_, i) => ({ t: start + i * step, bar: 1 + Math.floor((i + first) / count), at: (i + first) % count, beats: unit === 8 ? count * 3 : count, unit }));
test('one bar at the song\'s tempo, beat 1 first', () => expect(countIn(song(2, 0.5), 2, 1)).toEqual({ from: 2, lengthS: 2, clicks: [{ before: 2, first: true }, { before: 1.5, first: false }, { before: 1, first: false }, { before: 0.5, first: false }, { before: 0, first: true }] }));
test('from the middle of a bar it starts at that bar', () => { const c = countIn(song(2, 0.5), 5.3, 2)!; expect(c.from).toBe(4); expect(c.clicks.map((k) => k.first)).toEqual([true, false, false, false, true, false, false, false, true]); });
test('before the first beat the count is run backwards, so beat 1 stays beat 1', () => {
  const c = countIn(song(1.4, 0.4), 0, 1)!; expect(c.from).toBeCloseTo(0.2, 5);                  // three beats before a beat 1
  expect(c.clicks.map((k) => k.first)).toEqual([false, false, false, true, false]); expect(countIn(song(1.4, 0.4), 1.3, 1)!.from).toBeCloseTo(1.4, 5);
});
test('a pickup counts to its own place in the bar', () => { const c = countIn(song(1, 0.5, 4, 3), 0.9, 1)!; expect(c.from).toBe(1); expect(c.clicks.map((k) => k.first)).toEqual([false, true, false, false, false]); });
test('7/4 counts seven, 6/8 counts two', () => { expect(countIn(song(2, 0.5, 7), 2, 1)!.clicks.length).toBe(8); expect(countIn(song(2, 0.5, 2, 0, 8), 2, 1)!.clicks.length).toBe(3); });
test('no count without beats or when it is off', () => { expect(countIn([], 0, 1)).toBeNull(); expect(countIn(song(2, 0.5), 2, 0)).toBeNull(); });
test('settings: chords simple, numbers and metronome off, and nonsense is ignored', () => {
  expect(readSettings(undefined)).toEqual(DEFAULTS); expect(DEFAULTS).toMatchObject({ metronome: false, countIn: 0, detailed: false, numbers: false });
  expect(readSettings({ volume: 7, countIn: 'two', numbers: true, detailed: 1 })).toEqual({ ...DEFAULTS, numbers: true });
});
