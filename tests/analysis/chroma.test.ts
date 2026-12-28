import { expect, test } from 'vitest';
import { type ChromaFrame, ChromaStream } from '../../src/analysis/chroma.ts';
import { rfftMag } from '../../src/analysis/fft.ts';
import { fixture, fixtureIndex, random, toFloat } from '../fixtures.ts';

const songs = fixtureIndex('chroma');
const run = (x: Float32Array, sr: number, block: number) => {
  const s = new ChromaStream(sr), out: ChromaFrame[] = [];
  for (let i = 0; i < x.length; i += block) out.push(...s.push(x.subarray(i, i + block)));
  return out;
};

test('the FFT matches a plain Fourier sum', () => {
  const r = random(1), n = 64, x = Float32Array.from({ length: n }, r), got = rfftMag(x);
  expect(got.length).toBe(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { re += x[i] * Math.cos((2 * Math.PI * k * i) / n); im -= x[i] * Math.sin((2 * Math.PI * k * i) / n); }
    expect(got[k]).toBeCloseTo(Math.hypot(re, im), 4);
  }
});
test.each(['clean', 'noisy'])('chroma matches P6 on the %s song', (key) => {
  const f = songs[key], frames = run(toFloat(fixture(f.input)), f.sr, 1024), chroma = fixture(f.chroma), level = fixture(f.level), t = fixture(f.t);
  expect(frames.length).toBe(f.chroma.shape[0]);
  frames.forEach((fr, i) => {
    expect(fr.t).toBeCloseTo(t[i], 5);
    expect(Math.abs(fr.levelDb - level[i])).toBeLessThan(0.05);
    for (let k = 0; k < 12; k++) expect(Math.abs(fr.chroma[k] - chroma[i * 12 + k])).toBeLessThan(1e-3);
  });
});
test('block size does not change the result', () => {
  const f = songs.clean, x = toFloat(fixture(f.input)), a = run(x, f.sr, 1000);
  for (const block of [128, 48000]) expect(run(x, f.sr, block)).toEqual(a);
});
