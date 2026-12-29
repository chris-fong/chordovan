import { expect, test } from 'vitest';
import { chordParts, formatChord, keySignature } from '../../src/analysis/names.ts';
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

test.each([
  [3, 'm7b5', 7, 'D#m7b5'], [3, 'dim7', 0, 'D#dim7'], [1, 'dim', 0, 'C#dim'], [6, 'dim7', 0, 'F#dim7'], [8, 'dim7', 0, 'G#dim7'], [10, 'dim', 2, 'A#dim'],      // outside the key they lead up a half step
  [8, 'maj', 0, 'Ab'], [10, 'maj', 0, 'Bb'], [3, 'maj7', 7, 'Ebmaj7'],                                                         // borrowed major chords keep their flats
  [10, 'm7b5', 11, 'A#m7b5'], [7, 'm7b5', 8, 'Gm7b5'], [0, 'm7b5', 1, 'Cm7b5'], [10, 'dim', 8, 'Bbdim'],                         // chords of the key are spelled by the key
] as const)('%i %s in the major key of %i is %s', (root, quality, tonic, name) => expect(formatChord({ root, quality, bass: root }, { tonic, mode: 'major' })).toBe(name));
test('the ii of a minor key keeps its flat', () => expect(formatChord({ root: 10, quality: 'm7b5', bass: 10 }, { tonic: 8, mode: 'minor' })).toMatch(/^(A#|Bb)m7b5$/));
test('without a key a diminished chord is written with a sharp', () => { expect(formatChord({ root: 3, quality: 'm7b5', bass: 3 }, null)).toBe('D#m7b5'); expect(formatChord({ root: 3, quality: 'maj', bass: 3 }, null)).toBe('Eb'); });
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

test.each<[Quality, string]>([['aug', 'C+'], ['m7sus4', 'Cm7(sus4)'], ['m11', 'Cm11'], ['69', 'C6/9'], ['mmaj7', 'Cm(maj7)'], ['m7b5', 'Cm7b5'], ['7#5', 'C7#5'], ['maj7#11', 'Cmaj7#11'], ['9sus4', 'C9sus4'], ['add9', 'Cadd9'], ['13', 'C13']])
  ('%s is written in full', (quality, text) => expect(formatChord({ root: 0, quality, bass: 0 }, null)).toBe(text));

test.each([[0, 'major', 0], [7, 'major', 1], [4, 'minor', 1], [5, 'major', -1], [4, 'major', 4], [1, 'major', -5], [9, 'minor', 0]])
  ('key %i %s has signature %i', (tonic, mode, n) => expect(keySignature({ tonic, mode } as Key)).toBe(n));
