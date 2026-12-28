import { expect, test } from 'vitest';
import { chordParts, formatChord, keySignature, toStandard } from '../../src/analysis/names.ts';
import type { ChordLabel, Key, Quality } from '../../src/analysis/types.ts';

test.each([
  [{ root: 7, quality: 'maj', bass: 11 }, null, 'G/B'],
  [{ root: 4, quality: 'maj', bass: 8 }, null, 'E/G#'],     // bass spelled from the chord, not "Ab"
  [{ root: 0, quality: 'min', bass: 3 }, null, 'Cm/Eb'],
  [{ root: 0, quality: 'maj', bass: 5 }, null, 'C/F'],
  [{ root: 9, quality: 'm7', bass: 9 }, null, 'Am7'],
  [{ root: 10, quality: 'maj', bass: 10 }, { tonic: 5, mode: 'major' }, 'Bb'],
  [{ root: 10, quality: 'maj', bass: 10 }, { tonic: 11, mode: 'major' }, 'A#'],
  [{ root: 1, quality: 'maj', bass: 1 }, null, 'C#'],
  [{ root: 8, quality: 'maj', bass: 8 }, null, 'Ab'],
  [{ root: 11, quality: 'maj', bass: 3 }, { tonic: 4, mode: 'major' }, 'B/D#'],
  [{ root: 8, quality: '7', bass: 6 }, { tonic: 1, mode: 'major' }, 'Ab7/Gb'],
])('formats %o in %o as %s', (c, k, s) => expect(formatChord(c as ChordLabel, k as Key | null)).toBe(s));

test('no chord', () => expect(formatChord(null, null)).toBe('N.C.'));

test('never writes a double sharp or flat', () => {
  for (let tonic = 0; tonic < 12; tonic++) for (let root = 0; root < 12; root++) for (let bass = 0; bass < 12; bass++)
    for (const mode of ['major', 'minor'] as const)
      expect(formatChord({ root, quality: 'maj', bass }, { tonic, mode })).toMatch(/^[A-G][#b]?(\/[A-G][#b]?)?$/);
});

test('parts for drawing use real accidentals', () =>
  expect(chordParts({ root: 6, quality: 'm7b5', bass: 1 }, null)).toEqual({ root: 'F\u266F', quality: 'm7\u266D5', bass: 'C\u266F' }));
test('parts without a slash have no bass', () =>
  expect(chordParts({ root: 0, quality: 'add9', bass: 0 }, null)).toEqual({ root: 'C', quality: 'add9', bass: null }));

test.each([['9', '7'], ['11', '7'], ['13', '7'], ['7b9', '7'], ['7#9', '7'], ['7b5', '7'], ['7#5', '7'],
  ['maj9', 'maj7'], ['m9', 'm7'], ['dim7', 'dim'], ['7sus4', 'sus4'], ['add9', 'add9'], ['6', '6']])
  ('%s reduces to %s', (a, b) => expect(toStandard(a as Quality)).toBe(b));

test.each([[0, 'major', 0], [7, 'major', 1], [4, 'minor', 1], [5, 'major', -1], [4, 'major', 4], [1, 'major', -5], [9, 'minor', 0]])
  ('key %i %s has signature %i', (tonic, mode, n) => expect(keySignature({ tonic, mode } as Key)).toBe(n));
