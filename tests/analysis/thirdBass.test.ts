import { describe, expect, it } from 'vitest';
import type { Twin } from '../../src/analysis/repeats.ts';
import { thirdInBass } from '../../src/analysis/thirdBass.ts';

const E = 4, G_SHARP = 8, FRAMES = 16;
/** Beats of 16 frames; for each, how much the model gives E and G sharp as the bass. */
function song(beats: [e: number, gSharp: number][]): { bass: Float32Array; spans: [number, number][]; twins: Twin[][] } {
  const bass = new Float32Array(beats.length * FRAMES * 13).fill(0.01);
  beats.forEach(([e, g], b) => { for (let f = b * FRAMES; f < (b + 1) * FRAMES; f++) { bass[f * 13 + 1 + E] = e; bass[f * 13 + 1 + G_SHARP] = g; } });
  return { bass, spans: beats.map((_, b) => [b * FRAMES, (b + 1) * FRAMES]), twins: beats.map(() => []) };
}

describe('thirdInBass', () => {
  it('leaves a chord alone where the third is hardly heard', () => { expect(thirdInBass(E, 0, 64, song([[0.8, 0.01], [0.85, 0.02], [0.8, 0.03], [0.7, 0.01]]))).toBe(false); });
  it('hears the third behind a louder root', () => { expect(thirdInBass(E, 0, 64, song([[0.5, 0.18], [0.35, 0.48], [0.5, 0.24], [0.2, 0.04]]))).toBe(true); });
  it('does not take a note that walks to the next chord for the bass', () => { expect(thirdInBass(E, 0, 64, song([[0.7, 0.01], [0.6, 0.05], [0.5, 0.05], [0.1, 0.6]]))).toBe(false); });
  it('nor at the end of a chord of two beats', () => { expect(thirdInBass(E, 0, 32, song([[0.6, 0.1], [0.2, 0.5]]))).toBe(false); expect(thirdInBass(E, 0, 32, song([[0.3, 0.4], [0.6, 0.1]]))).toBe(true); });
  it('judges a chord shorter than a beat by itself', () => { expect(thirdInBass(E, 2, 8, song([[0.2, 0.6], [0.8, 0.01]]))).toBe(true); });
  it('lets the other rounds of a chorus have a say', () => {
    const s = song([[0.6, 0.1], [0.65, 0.12], [0.7, 0.12], [0.6, 0.05], [0.3, 0.4], [0.3, 0.5], [0.3, 0.4], [0.6, 0.05]]);
    expect(thirdInBass(E, 0, 64, s)).toBe(false);
    for (let b = 0; b < 4; b++) s.twins[b].push({ beat: b + 4, weight: 0.8 });
    expect(thirdInBass(E, 0, 64, s)).toBe(true);
  });
});
