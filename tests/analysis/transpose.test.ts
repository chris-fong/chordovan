import { expect, test } from 'vitest';
import { formatKey } from '../../src/analysis/keyTracker.ts';
import { formatChord } from '../../src/analysis/names.ts';
import { clampSemitones, spellingKey, transposeChord, transposeKey } from '../../src/analysis/transpose.ts';
import type { Quality } from '../../src/analysis/types.ts';

const c = (root: number, quality: Quality = 'maj', bass = root) => ({ root, quality, bass });
test('root and slash bass move together', () => { expect(formatChord(transposeChord(c(7, 'maj', 11), 2), null)).toBe('A/C#'); expect(formatChord(transposeChord(c(0, '6'), -1), null)).toBe('B6'); expect(transposeChord(null, 5)).toBeNull(); });
test('an octave changes no names', () => { for (const n of [-12, 0, 12]) expect(transposeChord(c(9, 'm7', 7), n)).toEqual(c(9, 'm7', 7)); });
test('the key moves too, and chords follow its spelling', () => {
  const k = transposeKey({ signature: 1, key: { tonic: 7, mode: 'major' } }, 3); expect(formatKey(k)).toBe('B\u266D major, 2\u266D'); expect(formatChord(transposeChord(c(0), 3), spellingKey(k))).toBe('Eb');
});
test('a signature without a mode moves as well', () => { expect(transposeKey({ signature: 1, key: null }, 2)).toEqual({ signature: 3, key: null }); expect(transposeKey({ signature: 0, key: null }, 1).signature).toBe(-5); expect(spellingKey({ signature: -5, key: null })).toEqual({ tonic: 1, mode: 'major' }); });
test('settings are whole and within an octave', () => expect([-20, -12, 2.4, 13, NaN].map(clampSemitones)).toEqual([-12, -12, 2, 12, 0]));
