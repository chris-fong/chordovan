import { describe, expect, it } from 'vitest';
import { STATES } from '../../src/analysis/chordSpace.ts';
import { type Look, trustSlow } from '../../src/analysis/slowLook.ts';
import type { Quality } from '../../src/analysis/types.ts';

const FRAMES = 4, K = STATES.length;
type Beat = [root: number, quality: Quality, bass: number, surer?: number];
const A = 9, B = 11, D = 2, E = 4, F_SHARP = 6, C_SHARP = 1;
const chordOf = (root: number, quality: Quality): number => STATES.findIndex((s) => s?.root === root && s.quality === quality);
/** A reading of one chord a beat. Each chord scores 0, or as said, and all others -4. */
function look(beats: Beat[]): Look {
  const n = beats.length * FRAMES, scores = new Float32Array(n * K).fill(-4), basses = new Float32Array(n * 12).fill(-4), path = new Int32Array(n);
  beats.forEach(([root, quality, bass, surer = 0], b) => { for (let f = b * FRAMES; f < (b + 1) * FRAMES; f++) { const c = chordOf(root, quality); scores[f * K + c] = surer; basses[f * 12 + bass] = 0; path[f] = 1 + (c - 1) * 12 + bass; } });
  return { scores, basses, path };
}
const spans = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [i * FRAMES, (i + 1) * FRAMES]);
const trusted = (one: Beat[], two: Beat[]): number[] => trustSlow(spans(one.length), look(one), look(two)).flatMap((t, i) => (t ? [i] : []));

describe('trustSlow', () => {
  it('takes a different harmony that was missed, even for one beat', () => { expect(trusted([[B, 'min', B], [A, 'maj', C_SHARP], [D, 'maj', D], [D, 'maj', D]], [[B, 'min', B], [A, 'maj', C_SHARP], [D, 'maj', D], [A, 'maj', C_SHARP]])).toEqual([3]); });
  it('does not take the notes of the same chord over a walking bass for a new one', () => { expect(trusted([[F_SHARP, 'min', F_SHARP], [F_SHARP, 'min', F_SHARP], [F_SHARP, 'min', F_SHARP]], [[F_SHARP, 'min', F_SHARP], [F_SHARP, 'min', F_SHARP], [A, 'maj', C_SHARP]])).toEqual([]); });
  it('knows that the seventh belongs to the chord', () => { expect(trusted([[B, '7', B], [B, '7', B], [B, '7', B]], [[B, '7', B], [F_SHARP, 'min', F_SHARP], [F_SHARP, 'min', F_SHARP]])).toEqual([]); });
  it('leaves the bass to the first look where the chord is the same', () => { expect(trusted([[B, 'maj', B], [B, 'maj', B]], [[B, 'maj', 3, 5], [B, 'maj', 3, 5]])).toEqual([]); });
  it('takes a related chord that lasts two beats and is heard more surely', () => {
    const one: Beat[] = [[E, 'maj', E], [D, 'maj', F_SHARP], [D, 'maj', F_SHARP]];
    expect(trusted(one, [[E, 'maj', E], [F_SHARP, 'min', F_SHARP, 2], [F_SHARP, 'min', F_SHARP, 2]])).toEqual([1, 2]);
    expect(trusted(one, [[E, 'maj', E], [F_SHARP, 'min', F_SHARP, -2], [F_SHARP, 'min', F_SHARP, -2]])).toEqual([]);
  });
  it('takes no chord from silence and gives none to it', () => { const one = look([[A, 'maj', A], [A, 'maj', A]]), two = look([[A, 'maj', A], [E, 'maj', E]]); one.path.fill(0, FRAMES); expect(trustSlow(spans(2), one, two)).toEqual([false, false]); });
});
