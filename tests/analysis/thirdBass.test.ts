import { describe, expect, it } from 'vitest';
import type { Twin } from '../../src/analysis/repeats.ts';
import { type HeardBass, climbs, leadsUp, stepsDown, thirdInBass } from '../../src/analysis/thirdBass.ts';

const E = 4, G_SHARP = 8, FRAMES = 16;
/** Beats of 16 frames; for each, how much the model gives E and G sharp as the bass, and how many dB louder than E it is measured. */
function song(beats: [e: number, gSharp: number, db?: number][], other = G_SHARP): HeardBass & { twins: Twin[][] } {
  const bass = new Float32Array(beats.length * FRAMES * 13).fill(0.01);
  beats.forEach(([e, g], b) => { for (let f = b * FRAMES; f < (b + 1) * FRAMES; f++) { bass[f * 13 + 1 + E] = e; bass[f * 13 + 1 + other] = g; } });
  return { bass, spans: beats.map((_, b) => [b * FRAMES, (b + 1) * FRAMES]), twins: beats.map(() => []), louder: (_a, _b, from, to) => { const own = beats.slice(Math.round(from / FRAMES), Math.max(1, Math.round(to / FRAMES))).map((b) => b[2] ?? 0); return own.reduce((s, v) => s + v, 0) / own.length; } };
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
  it('takes a weak hint when the sound itself is clear, and not without', () => {
    expect(thirdInBass(E, 0, 16, song([[0.7, 0.1]]))).toBe(false); expect(thirdInBass(E, 0, 16, song([[0.7, 0.1, 15]]))).toBe(true);
    expect(thirdInBass(E, 0, 16, song([[0.9, 0.001, 8]]))).toBe(false);          // a loud note the model hears nothing of is somebody else's
  });
});

describe('stepsDown', () => {
  const D = 2, down = (beats: [number, number, number?][]): number | null => stepsDown(E, 0, beats.length * FRAMES, song(beats, D));
  it('finds where E goes over its seventh', () => { expect(down([[0.9, 0.01, -15], [0.9, 0.02, -15], [0.6, 0.15, 10], [0.6, 0.15, 10]])).toBe(2 * FRAMES); });
  it('needs the sound to say so', () => { expect(down([[0.9, 0.01, -15], [0.9, 0.02, -15], [0.6, 0.15, 0], [0.6, 0.15, 0]])).toBeNull(); });
  it('leaves a single passing beat alone', () => { expect(down([[0.9, 0.01, -15], [0.9, 0.01, -15], [0.9, 0.01, -15], [0.3, 0.6, 12]])).toBeNull(); });
  it('leaves a chord alone that is too short to hold two', () => { expect(down([[0.9, 0.01, -15], [0.3, 0.6, 12], [0.3, 0.6, 12]])).toBeNull(); });
});

describe('leadsUp', () => {
  const up = (beats: [number, number, number?][]): number | null => leadsUp(E, 0, beats.length * FRAMES, song(beats));
  it('finds where the bass of E goes to its third on the way to A', () => { expect(up([[0.98, 0.001, -12], [0.98, 0.001, -12], [0.88, 0.08, 10], [0.7, 0.22, 9], [0.65, 0.2, 13]])).toBe(2 * FRAMES); });
  it('even after a single beat on the root', () => { expect(up([[0.98, 0.001, -12], [0.7, 0.22, 9], [0.65, 0.2, 13]])).toBe(FRAMES); });
  it('but not for one passing beat', () => { expect(up([[0.98, 0.001, -12], [0.98, 0.001, -12], [0.98, 0.001, -12], [0.3, 0.6, 12]])).toBeNull(); });
});

describe('climbs', () => {
  const F_SHARP = 6;
  /** For every beat, how many dB F sharp and G sharp are louder than E, and the model's hint of G sharp. */
  const climb = (beats: [second: number, third: number, hint: number][]) => {
    const s = song(beats.map(([, , h]) => [0.6, h]));
    return climbs(E, 0, beats.length * FRAMES, { ...s, louder: (a, _b, from) => { const b = beats[Math.round(from / FRAMES)]; return a === F_SHARP ? b[0] : a === G_SHARP ? b[1] : -20; } });
  };
  it('finds root, second and third, one a beat', () => { expect(climb([[-14, -17, 0.01], [11, 6, 0.02], [4, 22, 0.19]])).toEqual({ second: FRAMES, last: 2 * FRAMES, third: true }); });
  it('leaves the last beat its name where the third is less sure', () => { expect(climb([[-14, -17, 0.01], [11, 6, 0.02], [-8, 7, 0.06]])?.third).toBe(false); expect(climb([[-14, -17, 0.01], [11, 6, 0.02], [4, 9, 0.001]])?.third).toBe(false); });
  it('not where the chord was held before', () => { expect(climb([[-14, -17, 0.01], [-3, 4, 0.02], [4, 22, 0.19]])).toBeNull(); expect(climb([[-14, -17, 0.01], [-14, -17, 0.01], [11, 6, 0.02], [4, 22, 0.19]])).toBeNull(); });
  it('nor where the bass goes back to the root', () => { expect(climb([[-14, -17, 0.01], [11, 6, 0.02], [-9, -12, 0.01]])).toBeNull(); });
});
