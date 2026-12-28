import { expect, test } from 'vitest';
import { Resampler } from '../../src/analysis/resample.ts';
import { rms, sine } from '../fixtures.ts';

const db = (a: number, b: number) => 20 * Math.log10(a / b);
const middle = (x: Float32Array) => x.subarray(4000, x.length - 4000);

test.each([44100, 48000, 96000])('%i Hz: keeps 1 kHz, removes 15 kHz', (rate) => {
  const keep = sine(1000, rate, 2), drop = sine(15000, rate, 2);
  expect(Math.abs(db(rms(middle(new Resampler(rate, 22050).push(keep))), rms(keep)))).toBeLessThan(0.1);
  expect(db(rms(middle(new Resampler(rate, 22050).push(drop))) + 1e-12, rms(drop))).toBeLessThan(-60);
});
test.each([44100, 48000, 96000])('%i Hz: length stays right over a minute of small blocks', (rate) => {
  const r = new Resampler(rate, 22050), block = new Float32Array(1024); let out = 0, n = 0;
  while (n < rate * 60) { out += r.push(block).length; n += block.length; }
  expect(Math.abs(out - (n * 22050) / rate)).toBeLessThanOrEqual(1);
});
test('block size does not change the result', () => {
  const x = sine(777, 48000, 0.5), whole = new Resampler(48000, 22050).push(x);
  for (const size of [1, 128, 1000]) {
    const r = new Resampler(48000, 22050), parts: number[] = [];
    for (let i = 0; i < x.length; i += size) parts.push(...r.push(x.subarray(i, i + size)));
    expect(Float32Array.from(parts)).toEqual(whole);
  }
});
test('equal rates pass through', () => { const x = sine(500, 22050, 0.1); expect(new Resampler(22050, 22050).push(x)).toEqual(x); });
