import { expect, test } from 'vitest';
import { hann, rfftMag } from '../../src/analysis/fft.ts';
import { findPeaks, type Peak, SteadyPeaks } from '../../src/analysis/peaks.ts';
import { sine } from '../fixtures.ts';
import { chord, mix, noise, SR } from '../synth.ts';

const N = 4096, window = hann(N);
const peaksAt = (x: Float32Array, at: number) => findPeaks(rfftMag(Float32Array.from(window, (w, i) => w * x[at + i])), SR, N);

test.each([443.7, 110.3, 1999.1])('measures %f Hz within 0.5 Hz', (f) => {
  const p = peaksAt(sine(f, SR, 0.3), 0).reduce((a, b) => (b.amp > a.amp ? b : a));
  expect(Math.abs(p.freq - f)).toBeLessThan(0.5);
});
test('silence has no peaks', () => expect(peaksAt(new Float32Array(N), 0)).toEqual([]));
test('separates two notes a semitone apart from C5 up (lower down the window is too short to resolve them)', () => {
  const p = peaksAt(mix(sine(523.3, SR, 0.3), sine(554.4, SR, 0.3)), 0).filter((q) => q.amp > 1);
  expect(p.some((q) => Math.abs(q.freq - 523.3) < 2) && p.some((q) => Math.abs(q.freq - 554.4) < 2)).toBe(true);
});
test('keeps a held tone, drops a burst that lasts one frame', () => {
  const steady = new SteadyPeaks(), tone: Peak = { freq: 440, amp: 1 }, hit: Peak = { freq: 1500, amp: 5 };
  const out = [[tone], [tone, hit], [tone], [tone]].map((p) => steady.push(p).map((q) => q.freq));
  expect(out).toEqual([[], [], [440], [440]]);
});
test('follows vibrato but not a jump to another note', () => {
  const steady = new SteadyPeaks(); let last: Peak[] = [];
  for (const freq of [440, 446, 440, 434]) last = steady.push([{ freq, amp: 1 }]);
  expect(last.length).toBe(1);
  expect(steady.push([{ freq: 466, amp: 1 }])).toEqual([]);
});
test('most of a chord survives, most of a noise burst does not', () => {
  // share of the spectrum's peak energy that is still there after both filters
  const kept = (x: Float32Array) => {
    const s = new SteadyPeaks(); let all = 0, out = 0;
    for (let at = 0, i = 0; at + N <= x.length; at += 1024, i++) {
      const mag = rfftMag(Float32Array.from(window, (w, j) => w * x[at + j])), steady = s.push(findPeaks(mag, SR, N));
      if (i < 3) continue;
      for (let k = 1; k < mag.length - 1; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) all += mag[k] ** 2;
      for (const p of steady) out += p.amp ** 2;
    }
    return out / all;
  };
  expect(kept(chord([60, 64, 67], 1))).toBeGreaterThan(0.8);
  for (const seed of [1, 2, 3]) expect(kept(noise(1, 0.1, seed))).toBeLessThan(0.3);
});
