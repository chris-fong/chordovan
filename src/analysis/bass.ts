import { hann, RealFft } from './fft.ts';
import { findPeaks, type Peak, SteadyPeaks } from './peaks.ts';
import { Resampler } from './resample.ts';

const RATE = 2205, WINDOW = 1323, HOP = 220, FFT = 4096;         // 0.6 s of sound every 0.1 s: long enough to tell low E from F
const LOWEST = 28, HIGHEST = 59;                                  // E1 to B3
const HARMONICS = 4, FADE = 0.8, NEAR = 2 ** (45 / 1200), LOW_BIAS = 0.75, SILENCE = 1e-3;

/** Reads the bass note by adding up each candidate's first harmonics, so a missing fundamental does not hide it. */
export class BassReader {
  readonly #resample: Resampler;
  readonly #fft = new RealFft(FFT);
  readonly #window = hann(WINDOW);
  readonly #scale: number;
  #steady = new SteadyPeaks(2);
  #ref = 440;
  #buffer = new Float32Array(0);
  #index = 0;

  constructor(sr: number) { this.#resample = new Resampler(sr, RATE); this.#scale = 2 / this.#window.reduce((a, v) => a + v, 0); }

  tune(cents: number): void { this.#ref = 440 * 2 ** (cents / 1200); }

  /** One reading per 0.1 s: 12 shares that add up to 1, or all 0 when no bass is heard. `t` is the middle of the window. */
  push(x: Float32Array): { t: number; bass: Float32Array }[] {
    const y = this.#resample.push(x), joined = new Float32Array(this.#buffer.length + y.length), out: { t: number; bass: Float32Array }[] = [];
    joined.set(this.#buffer); joined.set(y, this.#buffer.length);
    let at = 0;
    for (; at + WINDOW <= joined.length; at += HOP) {
      const frame = new Float32Array(FFT);
      for (let i = 0; i < WINDOW; i++) frame[i] = joined[at + i] * this.#window[i];
      const { re, im } = this.#fft.run(frame), mag = Float32Array.from(re, (r, k) => Math.hypot(r, im[k]) * this.#scale);
      out.push({ t: (this.#index++ * HOP + WINDOW / 2) / RATE, bass: this.#read(this.#steady.push(findPeaks(mag, RATE, FFT, -45, FFT / WINDOW))) });
    }
    this.#buffer = joined.slice(at);
    return out;
  }

  #read(peaks: Peak[]): Float32Array {
    const near = (f: number): number => { let a = 0; for (const p of peaks) if (p.freq < f * NEAR && p.freq > f / NEAR && p.amp > a) a = p.amp; return a; };
    const scores = new Float64Array(HIGHEST - LOWEST + 1), out = new Float32Array(12);
    for (let i = 0; i < scores.length; i++) {
      const f = this.#ref * 2 ** ((LOWEST + i - 69) / 12), found = Array.from({ length: HARMONICS }, (_, h) => near(f * (h + 1)));
      if (!found[0] && found.filter((a) => a > 0).length < 2) continue;
      scores[i] = found.reduce((sum, a, h) => sum + a * FADE ** h, 0) * LOW_BIAS ** (i / 12);
    }
    const top = Math.max(...scores);
    if (top < SILENCE) return out;
    let sum = 0;
    for (let i = 0; i < scores.length; i++) { const s = (scores[i] / top) ** 3; out[(LOWEST + i) % 12] += s; sum += s; }
    return out.map((v) => v / sum);
  }
}
