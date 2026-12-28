import { expect, test } from 'vitest';
import { RECIPES, refineFlatFive, scoreFrames, STATES } from '../../src/analysis/chordSpace.ts';
import { HEADS, type ModelFrames } from '../../src/model/models.ts';

const TRIADS = ['maj', 'min', 'sus4', 'sus2', 'dim', 'aug'];
/** One frame with 0.9 on each named part and the rest shared out. */
function frame(parts: { triad: number; seventh?: number; ninth?: number; eleventh?: number; thirteenth?: number }): ModelFrames {
  const head = (n: number, at: number) => { const a = new Float32Array(n).fill(0.1 / (n - 1)); a[at] = 0.9; return a; };
  return { frames: 1, triad: head(HEADS.triad, parts.triad), bass: head(13, 0), seventh: head(4, parts.seventh ?? 0), ninth: head(4, parts.ninth ?? 0), eleventh: head(3, parts.eleventh ?? 0), thirteenth: head(3, parts.thirteenth ?? 0) };
}
const bestOf = (m: ModelFrames) => { const s = scoreFrames(m); return STATES[s.reduce((b, v, i) => (v > s[b] ? i : b), 0)]; };

test('there are 265 states', () => { expect(STATES.length).toBe(265); expect(STATES[0]).toBeNull(); });
test('every recipe wins its own frame, on every root', () => {
  for (const [quality, r] of Object.entries(RECIPES)) for (let root = 0; root < 12; root++)
    expect(bestOf(frame({ ...r, triad: 1 + TRIADS.indexOf(r.triad) * 12 + root }))).toEqual({ root, quality });
});
test.each([
  ['a 6th', { triad: 1, thirteenth: 1 }, '6'], ['an added 9th', { triad: 1, ninth: 1 }, 'add9'], ['half-diminished', { triad: 49, seventh: 2 }, 'm7b5'],
  ['a 13th with an 11th', { triad: 1, seventh: 2, ninth: 1, eleventh: 1, thirteenth: 1 }, '13'], ['a sharp 9', { triad: 1, seventh: 2, ninth: 2 }, '7#9'], ['a flat 9', { triad: 1, seventh: 2, ninth: 3 }, '7b9'],
])('%s', (_n, parts, quality) => expect(bestOf(frame(parts))?.quality).toBe(quality));
test('nothing harmonic is no chord', () => expect(bestOf(frame({ triad: 0 }))).toBeNull());

test('flat five', () => {
  const chroma = new Float32Array(12); chroma[0] = 1; chroma[4] = 1; chroma[6] = 0.8; chroma[7] = 0.4;
  expect(refineFlatFive('7', 0, chroma)).toBe('7b5'); expect(refineFlatFive('maj', 0, chroma)).toBe('maj');
  chroma[7] = 0.8; expect(refineFlatFive('7', 0, chroma)).toBe('7');
});
