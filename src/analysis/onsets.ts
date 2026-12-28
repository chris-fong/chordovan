import { hann, RealFft } from './fft.ts';

const FFT = 1024, HOP = 220, BANDS = 24, LOW_HZ = 40, HIGH_HZ = 9000, BASS_HZ = 170, GAMMA = 200, LAG = 2, EARLY_S = 0.012;

export interface Onset {
  t: number;
  /** Rise in level since a moment ago: over all bands, and in the bass bands only. */
  all: number;
  low: number;
  /** Rise per band, and pitch content, for comparing one moment with another. */
  bands: Float32Array;
  chroma: Float32Array;
}

/** Turns sound into a curve that jumps where notes and drums begin, about 100 values a second. */
export class OnsetCurve {
  readonly rate: number;
  readonly #sr: number;
  readonly #fft = new RealFft(FFT);
  readonly #window = hann(FFT);
  readonly #scale = 4 / FFT;
  readonly #edges: number[];
  readonly #lowBands: number;
  readonly #pc: Int8Array;
  #past: Float32Array[] = [];
  #buffer = new Float32Array(0);
  #index = 0;

  constructor(sr: number) {
    this.#sr = sr; this.rate = sr / HOP;
    this.#edges = Array.from({ length: BANDS + 1 }, (_, i) => (LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / BANDS) * FFT) / sr);
    this.#lowBands = this.#edges.filter((e) => (e * sr) / FFT <= BASS_HZ).length - 1;
    this.#pc = Int8Array.from({ length: FFT / 2 + 1 }, (_, k) => { const f = (k * sr) / FFT; return f < 200 || f > 2000 ? -1 : ((Math.round(12 * Math.log2(f / 440)) + 9) % 12 + 12) % 12; });
  }

  push(x: Float32Array): Onset[] {
    const joined = new Float32Array(this.#buffer.length + x.length), out: Onset[] = [];
    joined.set(this.#buffer); joined.set(x, this.#buffer.length);
    let at = 0;
    for (; at + FFT <= joined.length; at += HOP) out.push(this.#frame(joined, at));
    this.#buffer = joined.slice(at);
    return out;
  }

  #frame(x: Float32Array, at: number): Onset {
    const { re, im } = this.#fft.run(x, at, this.#window), level = new Float32Array(BANDS), chroma = new Float32Array(12), bands = new Float32Array(BANDS);
    const mag = (k: number) => Math.sqrt(re[k] * re[k] + im[k] * im[k]) * this.#scale;
    for (let b = 0; b < BANDS; b++) {
      const from = Math.max(1, Math.round(this.#edges[b])), to = Math.max(from + 1, Math.round(this.#edges[b + 1]));
      let sum = 0;
      for (let k = from; k < to; k++) sum += mag(k);
      level[b] = Math.log1p(GAMMA * sum / Math.sqrt(to - from));
    }
    for (let k = 1; k < this.#pc.length; k++) if (this.#pc[k] >= 0) chroma[this.#pc[k]] += mag(k);
    const before = this.#past.length === LAG ? this.#past.shift()! : level;
    this.#past.push(level);
    let all = 0, low = 0;
    for (let b = 0; b < BANDS; b++) { const d = Math.max(0, level[b] - before[b]); bands[b] = d; all += d / BANDS; if (b < this.#lowBands) low += d / this.#lowBands; }
    return { t: (this.#index++ * HOP + FFT / 2) / this.#sr + EARLY_S, all, low, bands, chroma };
  }
}
