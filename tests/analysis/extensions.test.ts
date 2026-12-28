import { expect, test } from 'vitest';
import { extend, type Heard, nothing, type Triad } from '../../src/analysis/extensions.ts';
import type { Quality } from '../../src/analysis/types.ts';

/** The log odds of each part against "none", and the pitches that sound. */
const heard = (odds: { b7?: number; maj7?: number; dim7?: number; n9?: number; s9?: number; b9?: number; n11?: number; s11?: number; n13?: number; b13?: number }, loud: Record<number, number> = {}): Heard => {
  const h = nothing(), o = (v?: number) => v ?? -7; h.frames = 1;
  h.seventh.set([0, o(odds.maj7), o(odds.b7), o(odds.dim7)]); h.ninth.set([0, o(odds.n9), o(odds.s9), o(odds.b9)]); h.eleventh.set([0, o(odds.n11), o(odds.s11)]); h.thirteenth.set([0, o(odds.n13), o(odds.b13)]);
  h.chroma[2] = 1; for (const [step, v] of Object.entries(loud)) h.chroma[(2 + +step) % 12] = v;
  return h;
};
test.each<[Triad, Parameters<typeof heard>, Quality]>([
  ['maj', [{}], 'maj'], ['maj', [{ b7: 0.5 }, { 10: 0.6 }], '7'], ['maj', [{ maj7: 0.5 }], 'maj7'], ['maj', [{ b7: 1, n9: 0.5 }, { 10: 0.8 }], '9'], ['maj', [{ maj7: 1, n9: 0.5 }], 'maj9'], ['maj', [{ b7: 1, n11: 0 }, { 10: 0.8 }], '11'],
  ['maj', [{ b7: 1, n13: 1 }, { 10: 0.8 }], '13'], ['maj', [{ b7: 1, b9: 1 }, { 10: 0.8 }], '7b9'], ['maj', [{ b7: 1, s9: 1 }, { 10: 0.8 }], '7#9'], ['maj', [{ b7: 1, s11: 1 }, { 10: 0.8 }], '7#11'], ['maj', [{ maj7: 1, s11: 1 }], 'maj7#11'], ['maj', [{ b7: 1, b13: 1 }, { 10: 0.8 }], '7b13'],
  ['maj', [{ n9: 1 }], 'add9'], ['maj', [{ n13: 1 }], '6'], ['maj', [{ n9: 1, n13: 1 }], '69'],
  ['min', [{}], 'min'], ['min', [{ b7: 0 }, { 10: 0.6 }], 'm7'], ['min', [{ b7: 1, n9: 0 }, { 10: 0.8 }], 'm9'], ['min', [{ b7: 1, n11: 0 }, { 10: 0.8 }], 'm11'], ['min', [{ n13: 1 }], 'm6'], ['min', [{ n9: 1 }], 'madd9'], ['min', [{ maj7: 2 }], 'mmaj7'],
  ['dim', [{}], 'dim'], ['dim', [{ b7: 1 }, { 10: 0.8 }], 'm7b5'], ['dim', [{ dim7: 1 }], 'dim7'], ['aug', [{}], 'aug'], ['aug', [{ b7: 1 }, { 10: 0.8 }], '7#5'], ['aug', [{ maj7: 1 }], 'maj7#5'],
  ['sus4', [{}], 'sus4'], ['sus4', [{ b7: 1 }, { 10: 0.8 }], '7sus4'], ['sus4', [{ b7: 1, n9: 0 }, { 10: 0.8 }], '9sus4'], ['sus2', [{}], 'sus2'],
])('%s with %j is %s', (triad, given, name) => expect(extend(triad, 2, heard(...given))).toBe(name));
test('a 7th the model doubts but that sounds loud is taken; one that hardly sounds is not', () => { expect(extend('min', 2, heard({ b7: -0.6 }, { 10: 0.8 }))).toBe('m7'); expect(extend('maj', 2, heard({ b7: -1.8 }, { 10: 0.3 }))).toBe('maj'); });
