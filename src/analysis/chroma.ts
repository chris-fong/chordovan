import { hann, RealFft } from './fft.ts';

// Ported from P6 chordcore.py with its default Params
const FRAME_S = 0.186, HOP_DIVISOR = 4, LOW_HZ = 110, HIGH_HZ = 2000, WIDTH = 0.35, GAMMA = 50;

/** Samples between two frames at 22.05 kHz. */
export const CHROMA_HOP = 1024;

export interface ChromaFrame {
  /** Centre of the frame, in seconds. */
  t: number;
  chromaLin: Float32Array;
  /** Log-compressed, unit length. */
  chroma: Float32Array;
  /** Level between 110 and 2000 Hz, dB re full scale. */
  levelDb: number;
  /** Magnitude spectrum the frame came from. */
  mag: Float32Array;
}

export class ChromaStream {
  readonly #sr: number;
  readonly #fft: RealFft;
  readonly #hop: number;
  readonly #window: Float64Array;
  readonly #amp: number;
  readonly #power: number;
  readonly #band: [number, number];
  #bank: { bin: number; pc: number; w: number }[] = [];
  #buffer = new Float32Array(0);
  #index = 0;

  constructor(sr: number, tuningCents = 0) {
    this.#sr = sr;
    const n = 2 ** Math.round(Math.log2(FRAME_S * sr));
    this.#fft = new RealFft(n);
    this.#hop = n / HOP_DIVISOR;
    this.#window = hann(n);
    this.#amp = 2 / this.#window.reduce((a, v) => a + v, 0);
    this.#power = 2 / (n * this.#window.reduce((a, v) => a + v * v, 0));
    this.#band = [Math.ceil((LOW_HZ * n) / sr), Math.floor((HIGH_HZ * n) / sr)];
    this.tune(tuningCents);
  }

  /** Moves the semitone centres for music that is not at A = 440 Hz. */
  tune(cents: number): void {
    const n = this.#fft.size, ref = 440 * 2 ** (cents / 1200), margin = 2 ** (1 / 12);
    this.#bank = [];
    for (let bin = 1; bin <= n / 2; bin++) {
      const f = (bin * this.#sr) / n;
      if (f < LOW_HZ / margin || f > HIGH_HZ * margin) continue;
      const s = 12 * Math.log2(f / ref) + 9, k0 = Math.floor(s);
      for (let k = k0 - 1; k <= k0 + 2; k++) this.#bank.push({ bin, pc: ((k % 12) + 12) % 12, w: Math.exp(-0.5 * ((s - k) / WIDTH) ** 2) });
    }
  }

  get fftSize(): number { return this.#fft.size; }

  push(x: Float32Array): ChromaFrame[] {
    const joined = new Float32Array(this.#buffer.length + x.length), n = this.#fft.size, out: ChromaFrame[] = [];
    joined.set(this.#buffer); joined.set(x, this.#buffer.length);
    let at = 0;
    for (; at + n <= joined.length; at += this.#hop) out.push(this.#frame(joined, at));
    this.#buffer = joined.slice(at);
    return out;
  }

  #frame(x: Float32Array, at: number): ChromaFrame {
    const { re, im, size } = this.#fft.run(x, at, this.#window), lin = new Float32Array(12);
    let power = 0;
    for (let k = this.#band[0]; k <= this.#band[1]; k++) power += re[k] * re[k] + im[k] * im[k];
    const mag = new Float32Array(re.length);
    for (let k = 0; k < mag.length; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * this.#amp;
    const sums = new Float64Array(12);
    for (const { bin, pc, w } of this.#bank) sums[pc] += w * mag[bin];
    lin.set(sums);
    const top = Math.max(...sums) + 1e-12, log = sums.map((v) => Math.log1p((GAMMA * v) / top));
    const length = Math.sqrt(log.reduce((a, v) => a + v * v, 0)) + 1e-12;
    return { t: (this.#index++ * this.#hop + size / 2) / this.#sr, chromaLin: lin, chroma: Float32Array.from(log, (v) => v / length), levelDb: 10 * Math.log10(power * this.#power + 1e-20), mag };
  }
}
