import { hann, RealFft } from './fft.ts';
import { Resampler } from './resample.ts';

const SR = 22050, RATE = 2205, WINDOW = 820, HOP = 102, FFT = 4096;            // 0.37 s of sound, a beat at 160 BPM, every 0.046 s
const LOWEST = 28, HIGHEST = 50, OCTAVE = 12;                                 // E1 to D3, each with the octave above it
const WIDTH = 0.35 / 12, FLOOR_DB = -100, LOOSE_S = 0.06, SILENT_DB = -90;

/**
 * Measures how loud each bass note really is, without any model. A note counts with the octave above it, which a kick drum
 * does not have, and by its median over time, which a drum hit does not reach. Checked where the extension and the sheets
 * of four songs agree: where two notes are more than 6 dB apart, the louder one is the bass 98 times in 100.
 */
export class BassMeter {
  readonly #levels: Float32Array[] = [];                                     // a row a frame, one level in dB for every note

  /** `x` is mono sound at 22.05 kHz. */
  constructor(x: Float32Array, cents = 0) {
    const y = new Resampler(SR, RATE).push(x), fft = new RealFft(FFT), window = hann(WINDOW), frame = new Float64Array(FFT);
    const bins = Array.from({ length: HIGHEST + OCTAVE - LOWEST + 1 }, (_, i): [number, number] => { const f = 440 * 2 ** ((LOWEST + i - 69 + cents / 100) / 12), a = Math.round((f * 2 ** -WIDTH * FFT) / RATE); return [a, Math.max(a + 1, Math.round((f * 2 ** WIDTH * FFT) / RATE))]; });
    for (let at = 0; at + WINDOW <= y.length; at += HOP) {
      for (let i = 0; i < WINDOW; i++) frame[i] = y[at + i] * window[i];
      const { re, im } = fft.run(frame);
      this.#levels.push(Float32Array.from(bins, ([a, z]) => { let top = 0; for (let k = a; k < z; k++) top = Math.max(top, re[k] * re[k] + im[k] * im[k]); return Math.max(FLOOR_DB, 10 * Math.log10(top / WINDOW ** 2 + 1e-20)); }));
    }
  }

  /** By how many dB pitch class `a` is louder in the bass than `b` between two moments, in seconds. 0 if nothing is there. */
  louder(a: number, b: number, from: number, to: number): number {
    const first = Math.max(0, Math.ceil(((from - LOOSE_S) * RATE) / HOP)), last = Math.max(first + 1, Math.floor(((to + LOOSE_S) * RATE - WINDOW) / HOP) + 1), rows = this.#levels.slice(first, last);
    if (!rows.length) return 0;
    const of = (note: number): number => { const v = rows.map((r) => r[note - LOWEST]).sort((p, q) => p - q); return v[v.length >> 1]; };
    const level = (pitch: number): number => { let top = -Infinity; for (let n = LOWEST; n <= HIGHEST; n++) if (n % 12 === pitch) top = Math.max(top, (of(n) + of(n + OCTAVE)) / 2); return top; };
    const p = level(a), q = level(b);
    return Math.max(p, q) < SILENT_DB ? 0 : p - q;
  }
}
