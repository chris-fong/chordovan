import { hann, RealFft } from './fft.ts';
import { Resampler } from './resample.ts';

const RATE = 2205, WINDOW = 1323, HOP = 110, FFT = 4096;         // 0.6 s of sound every 0.05 s: long enough to tell low E from F
const LOWEST = 28, HIGHEST = 59;                                  // E1 to B3
const HARMONICS = 5, FADE = 0.8, WIDTH = 0.012, GAIN = 300, LOW_BIAS = 0.15, SILENCE = 1e-4, LEVEL_S = 4;

/** For every candidate note, where in the spectrum each of its harmonics lies. */
export type Bins = [from: number, to: number][][];
export const harmonicBins = (cents: number): Bins => Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => Array.from({ length: HARMONICS }, (_, h): [number, number] => {
  const at = ((h + 1) * 440 * 2 ** ((LOWEST + i - 69 + cents / 100) / 12) * FFT) / RATE, half = Math.max(1, Math.floor(at * WIDTH));
  return [Math.round(at) - half, Math.round(at) + half];
}).filter(([, to]) => to < FFT / 2));

/** Scores C to B as the bass, given a spectrum and how loud the music has been. */
export function lowestNote(mag: Float32Array, bins: Bins, level: number): Float32Array {
  const gain = GAIN / level, scores = bins.map((harmonics) => harmonics.reduce((sum, [from, to], h) => {
    let top = 0;
    for (let k = from; k <= to; k++) if (mag[k] > top) top = mag[k];
    return sum + FADE ** h * Math.log1p(gain * top);
  }, 0));
  const mean = scores.reduce((a, v) => a + v, 0) / scores.length, out = new Float32Array(12).fill(-Infinity);
  scores.forEach((s, i) => { const pc = (LOWEST + i) % 12; out[pc] = Math.max(out[pc], s - (LOW_BIAS * mean * i) / 12); });
  const centre = out.reduce((a, v) => a + v, 0) / 12, spread = Math.sqrt(out.reduce((a, v) => a + (v - centre) ** 2, 0) / 12) || 1;
  return out.map((v) => (v - centre) / spread);
}

/**
 * Finds the lowest note playing. Each candidate is scored by its first harmonics on a log scale, so a missing fundamental
 * does not hide it and a loud chord above does not drown it; between equals the lower one wins.
 */
export class BassReader {
  readonly #resample: Resampler;
  readonly #fft = new RealFft(FFT);
  readonly #window = hann(WINDOW);
  readonly #scale: number;
  #bins: Bins = [];
  #level = 0;
  #buffer = new Float32Array(0);
  #index = 0;

  constructor(sr: number) { this.#resample = new Resampler(sr, RATE); this.#scale = 2 / this.#window.reduce((a, v) => a + v, 0); this.tune(0); }

  tune(cents: number): void { this.#bins = harmonicBins(cents); }

  /** One reading per 0.05 s, C to B, with mean 0 and spread 1, or all 0 in silence. `t` is the middle of the window. */
  push(x: Float32Array): { t: number; bass: Float32Array }[] {
    const y = this.#resample.push(x), joined = new Float32Array(this.#buffer.length + y.length), out: { t: number; bass: Float32Array }[] = [];
    joined.set(this.#buffer); joined.set(y, this.#buffer.length);
    let at = 0;
    for (; at + WINDOW <= joined.length; at += HOP) {
      const frame = new Float64Array(FFT), mag = new Float32Array(FFT / 2);
      for (let i = 0; i < WINDOW; i++) frame[i] = joined[at + i] * this.#window[i];
      const { re, im } = this.#fft.run(frame);
      let top = 0;
      for (let k = 1; k < mag.length; k++) { mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * this.#scale; if (mag[k] > top) top = mag[k]; }
      this.#level = Math.max(top, this.#level * Math.exp(-HOP / RATE / LEVEL_S));
      out.push({ t: (this.#index++ * HOP + WINDOW / 2) / RATE, bass: this.#level < SILENCE || top < this.#level / 100 ? new Float32Array(12) : lowestNote(mag, this.#bins, this.#level) });
    }
    this.#buffer = joined.slice(at);
    return out;
  }
}
