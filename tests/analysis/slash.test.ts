import { expect, test } from 'vitest';
import { decideBass, renameByBass } from '../../src/analysis/slash.ts';
import type { Quality } from '../../src/analysis/types.ts';

const C = 0, D = 2, E = 4, F = 5, G = 7, A = 9, B = 11;
/** `p` on one note and the rest on the root. */
const dsp = (pc: number, p: number, root: number) => { const a = new Float32Array(12); a[root] += 1 - p; a[pc] += p; return a; };
const model = (pc: number, p: number, root: number) => Float32Array.from([0, ...dsp(pc, p, root)]);

test.each([
  ['both hear B under G', G, B, 0.8, B, 0.8, 2, B],
  ['the readers disagree', G, B, 0.8, D, 0.8, 2, G],
  ['both unsure', G, B, 0.45, B, 0.45, 2, G],
  ['an unusual bass needs more', C, F, 0.6, F, 0.6, 2, C],
  ['a clear unusual bass', C, F, 0.8, F, 0.8, 2, F],
  ['too short to trust', G, B, 0.8, B, 0.8, 0.3, G],
  ['the 2nd counts as usual', C, D, 0.65, D, 0.65, 2, D],
])('%s', (_n, root, mPc, mP, dPc, dP, seconds, want) => expect(decideBass(root, 'maj', model(mPc, mP, root), dsp(dPc, dP, root), seconds)).toBe(want));
test('no bass instrument, no slash', () => expect(decideBass(G, 'maj', model(B, 0.9, G), new Float32Array(12), 2)).toBe(G));

test.each<[number, Quality, number, number, Quality, number]>([
  [A, 'm7', C, C, '6', C], [C, '6', A, A, 'm7', A], [C, 'sus2', G, G, 'sus4', G], [C, 'sus4', F, F, 'sus2', F], [C, 'aug', E, E, 'aug', E],
  [G, 'maj', B, G, 'maj', B], [A, 'm7', A, A, 'm7', A], [B, 'dim7', D, D, 'dim7', D],
])('%i %s over %i', (root, quality, bass, r2, q2, b2) => expect(renameByBass({ root, quality, bass })).toEqual({ root: r2, quality: q2, bass: b2 }));
