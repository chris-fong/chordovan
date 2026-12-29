import { describe, expect, it } from 'vitest';
import { hintsMinor, turnsMinor } from '../../src/analysis/turnsMinor.ts';
import { chord, join, noise, mix, SR } from '../synth.ts';

const D = 2, MAJOR = [50, 57, 62, 66, 69], MINOR = [50, 57, 62, 65, 69], BEAT = 0.375, beats = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [i * BEAT, (i + 1) * BEAT]);
const song = (...parts: [notes: number[], beats: number][]): Float32Array => { const x = join(...parts.map(([n, b]) => chord(n, b * BEAT))); return mix(x, noise(x.length / SR, 0.002)); };

describe('turnsMinor', () => {
  it('finds the beat where D becomes Dm', () => { expect(turnsMinor(song([MAJOR, 6], [MINOR, 2]), 0, D, beats(8))).toBe(6); expect(turnsMinor(song([MAJOR, 4], [MINOR, 4]), 0, D, beats(8))).toBe(4); });
  it('leaves a chord alone that stays as it is', () => { expect(turnsMinor(song([MAJOR, 8]), 0, D, beats(8))).toBeNull(); expect(turnsMinor(song([MINOR, 8]), 0, D, beats(8))).toBeNull(); });
  it('leaves a single minor beat alone', () => { expect(turnsMinor(song([MAJOR, 7], [MINOR, 1]), 0, D, beats(8))).toBeNull(); });
  it('has no opinion about silence or a chord too short to turn', () => { expect(turnsMinor(new Float32Array(3 * SR), 0, D, beats(8))).toBeNull(); expect(turnsMinor(song([MAJOR, 1], [MINOR, 2]), 0, D, beats(3))).toBeNull(); });
});

describe('hintsMinor', () => {
  const FRAMES = 4, spans = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [i * FRAMES, (i + 1) * FRAMES]);
  /** For every beat, what the model gives D and Dm. */
  const heard = (beats: [major: number, minor: number][]): Float32Array => { const t = new Float32Array(beats.length * FRAMES * 73); beats.forEach(([a, b], i) => { for (let f = i * FRAMES; f < (i + 1) * FRAMES; f++) { t[f * 73 + 1 + D] = a; t[f * 73 + 13 + D] = b; } }); return t; };
  it('wants more than a trace of the minor chord', () => { expect(hintsMinor(D, [0, 1], { triad: heard([[0.5, 0.37], [0.4, 0.25]]), spans: spans(2), twins: [[], []] })).toBe(true); expect(hintsMinor(D, [0, 1], { triad: heard([[0.8, 0.03], [0.8, 0.01]]), spans: spans(2), twins: [[], []] })).toBe(false); });
  it('lets another round of the song speak for this one', () => { expect(hintsMinor(D, [0], { triad: heard([[0.8, 0.03], [0.5, 0.37]]), spans: spans(2), twins: [[{ beat: 1, weight: 0.8 }], []] })).toBe(true); });
});
