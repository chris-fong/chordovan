import { expect, test } from 'vitest';
import { hann, rfftMag } from '../../src/analysis/fft.ts';
import { findPeaks, SteadyPeaks } from '../../src/analysis/peaks.ts';
import { TuningEstimator } from '../../src/analysis/tuning.ts';
import { chord, join, mix, noise, SR } from '../synth.ts';

const N = 4096, HOP = 1024, window = hann(N);
function estimate(x: Float32Array): number | null {
  const steady = new SteadyPeaks(), tuning = new TuningEstimator();
  for (let at = 0; at + N <= x.length; at += HOP) tuning.push(steady.push(findPeaks(rfftMag(Float32Array.from(window, (w, i) => w * x[at + i])), SR, N)));
  return tuning.cents;
}
const song = (cents: number) => join(...[[48, 55, 64], [43, 59, 62], [45, 57, 60], [41, 57, 65]].map((c) => chord(c, 1, { cents })));

test.each([-40, -20, 0, 20, 40])('finds a detune of %i cents within 3', (cents) => expect(Math.abs(estimate(song(cents))! - cents)).toBeLessThan(3));
test('still right under drums', () => expect(Math.abs(estimate(mix(song(20), noise(4, 0.03)))! - 20)).toBeLessThan(4));
test('half a semitone out reads as +50 or -50, never near 0', () => expect(Math.abs(Math.abs(estimate(song(50))!) - 50)).toBeLessThan(3));
test('unknown before a second of tonal sound', () => { expect(estimate(song(20).subarray(0, SR * 0.8))).toBeNull(); expect(estimate(new Float32Array(SR * 3))).toBeNull(); });
