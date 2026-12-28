import { hann, RealFft } from './fft.ts';

export const CQT_BINS = 252, CQT_HOP = 512, CQT_SR = 22050;
const OCTAVES = 7, PER_OCTAVE = 36, C1_HZ = 32.70319566257483;
const RATIO = 2 ** (2 / PER_OCTAVE), Q = (RATIO + 1) / (RATIO - 1);
const SHORT_FFT = 1024;                         // librosa treats filters of up to half this length differently
const HALF = 20;                                // half-length of the 2:1 low-pass
const BLOCK = 2 ** (OCTAVES - 1);

/** Odd-length Kaiser low-pass at half the new Nyquist, 80 dB. */
const LOWPASS = (() => {
  const beta = 7.86, i0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 40; k++) s += t *= (x / (2 * k)) ** 2; return s; };
  const h = Float64Array.from({ length: 2 * HALF + 1 }, (_, i) => { const n = i - HALF; return (n === 0 ? 0.5 : Math.sin((Math.PI * n) / 2) / (Math.PI * n)) * i0(beta * Math.sqrt(1 - (n / (HALF + 1)) ** 2)); });
  const sum = h.reduce((a, v) => a + v, 0);
  return h.map((v) => v / sum);
})();

function halve(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length >> 1);
  for (let m = 0; m < out.length; m++) {
    let sum = 0;
    const from = Math.max(0, HALF - 2 * m), to = Math.min(2 * HALF, x.length - 1 - 2 * m + HALF);
    for (let i = from; i <= to; i++) sum += LOWPASS[i] * x[2 * m + i - HALF];
    out[m] = sum;
  }
  return out;
}

interface Kernel { start: number; re: Float64Array; im: Float64Array }

/**
 * The spectrum the chord model was trained on (librosa's hybrid_cqt), computed as sound arrives. Each octave uses the
 * same filters on audio at half the rate of the one above. Frames near the live edge are refined as more sound comes in.
 */
export class StreamingCqt {
  readonly #rowCapacity: number;
  readonly #rawCapacity: number;
  readonly #fft = new RealFft(SHORT_FFT);
  readonly #window = hann(SHORT_FFT);
  #kernels: Kernel[] = [];                      // for the top octave; the others reuse them
  #short: { bin: number; weights: Float64Array }[] = [];
  #rows: Float32Array;
  #firstRow = 0;                                // frame number of the first stored row
  #rowCount = 0;
  #raw: Float32Array;
  #rawStart = 0;                                // sample number of the first stored sample, a multiple of BLOCK
  #total = 0;
  #settled = new Array<number>(OCTAVES).fill(0);   // per octave: frames below this are final

  constructor(tuningCents: number, seconds = 6) {
    this.#rowCapacity = Math.ceil((seconds * CQT_SR) / CQT_HOP) + 8;
    this.#rawCapacity = Math.ceil((seconds + 2) * CQT_SR);
    this.#rows = new Float32Array(this.#rowCapacity * CQT_BINS);
    this.#raw = new Float32Array(0);
    this.tune(tuningCents);
  }

  /** Changes the assumed tuning and recomputes everything still held. */
  tune(cents: number): void {
    const top = C1_HZ * 2 ** (OCTAVES - 1 + cents / 1200);
    this.#kernels = []; this.#short = [];
    for (let j = 0; j < PER_OCTAVE; j++) {
      const f = top * 2 ** (j / PER_OCTAVE), length = (Q * CQT_SR) / f, before = Math.ceil(length / 2), n = before + Math.floor(length / 2);
      const w = hann(n), sum = w.reduce((a, v) => a + v, 0), k: Kernel = { start: -before, re: new Float64Array(n), im: new Float64Array(n) };
      for (let i = 0; i < n; i++) { const a = (2 * Math.PI * f * (i - before)) / CQT_SR; k.re[i] = (w[i] / sum) * Math.cos(a); k.im[i] = (-w[i] / sum) * Math.sin(a); }
      this.#kernels.push(k);
      if (2 ** Math.ceil(Math.log2(length)) >= SHORT_FFT) continue;
      const weights = new Float64Array(SHORT_FFT / 2 + 1);
      for (let b = 0; b < weights.length; b++) {
        let re = 0, im = 0;
        for (let i = 0; i < n; i++) { const a = (2 * Math.PI * b * i) / SHORT_FFT, c = Math.cos(a), s = Math.sin(a); re += k.re[i] * c - k.im[i] * s; im += k.re[i] * s + k.im[i] * c; }
        weights[b] = (Math.hypot(re, im) * length) / SHORT_FFT / Math.sqrt(SHORT_FFT);
      }
      this.#short.push({ bin: (OCTAVES - 1) * PER_OCTAVE + j, weights });
    }
    this.#settled.fill(this.#firstRow);
  }

  push(x: Float32Array): void {
    const keep = Math.max(0, this.#raw.length + x.length - this.#rawCapacity), drop = Math.min(this.#raw.length, Math.ceil(keep / BLOCK) * BLOCK);
    const joined = new Float32Array(this.#raw.length - drop + x.length);
    joined.set(this.#raw.subarray(drop)); joined.set(x, this.#raw.length - drop);
    this.#raw = joined; this.#rawStart += drop; this.#total += x.length;
  }

  /** The latest frames, oldest first. Frame k is centred on sample k * 512. */
  window(frames: number): { data: Float32Array; frames: number; firstFrame: number } {
    this.#update();
    const n = Math.min(frames, this.#rowCount), skip = this.#rowCount - n;
    return { data: this.#rows.slice(skip * CQT_BINS, this.#rowCount * CQT_BINS), frames: n, firstFrame: this.#firstRow + skip };
  }

  #update(): void {
    if (!this.#total) return;
    const end = 1 + Math.floor(this.#total / CQT_HOP), over = Math.max(0, end - this.#firstRow - this.#rowCapacity);
    if (over) { this.#rows.copyWithin(0, over * CQT_BINS); this.#firstRow += over; }
    this.#rowCount = end - this.#firstRow;

    let audio = this.#raw, audioStart = this.#rawStart;         // halved for each octave down
    const reach = -this.#kernels[0].start + 1;
    for (let o = 0; o < OCTAVES; o++) {
      const scale = 2 ** o, hop = CQT_HOP / scale, base = (OCTAVES - 1 - o) * PER_OCTAVE;
      const first = Math.max(this.#settled[o], this.#firstRow);
      for (let f = first; f < end; f++) {
        const row = (f - this.#firstRow) * CQT_BINS + base, centre = f * hop - audioStart;
        for (let j = 0; j < PER_OCTAVE; j++) this.#rows[row + j] = this.#respond(audio, centre, this.#kernels[j], scale);
        if (o === 0) this.#respondShort(audio, centre, (f - this.#firstRow) * CQT_BINS);
      }
      this.#settled[o] = Math.max(first, Math.floor((this.#total - (reach + 2 * HALF) * scale) / CQT_HOP));
      if (o < OCTAVES - 1) {
        // only the stretch the lower octaves still need
        const needed = Math.min(...this.#settled.slice(o + 1).map((s, i) => Math.max(s, this.#firstRow) * CQT_HOP - (reach + 4 * HALF) * 2 ** (o + 1 + i)));
        const from = Math.max(0, Math.floor((needed - audioStart * scale) / (BLOCK * scale)) * BLOCK);
        audio = halve(from ? audio.subarray(from) : audio); audioStart = (audioStart + from) / 2;
      }
    }
  }

  #respond(x: Float32Array, centre: number, k: Kernel, scale: number): number {
    const at = centre + k.start, from = Math.max(0, -at), to = Math.min(k.re.length, x.length - at);
    let re = 0, im = 0;
    for (let i = from; i < to; i++) { const v = x[at + i]; re += v * k.re[i]; im += v * k.im[i]; }
    return Math.sqrt((re * re + im * im) * k.re.length * scale);
  }

  #respondShort(x: Float32Array, centre: number, row: number): void {
    const frame = new Float32Array(SHORT_FFT), at = centre - SHORT_FFT / 2;
    for (let i = Math.max(0, -at), to = Math.min(SHORT_FFT, x.length - at); i < to; i++) frame[i] = x[at + i];
    const { re, im } = this.#fft.run(frame, 0, this.#window);
    const mag = Float64Array.from(re, (r, k) => Math.hypot(r, im[k]));
    for (const { bin, weights } of this.#short) { let sum = 0; for (let b = 0; b < mag.length; b++) sum += weights[b] * mag[b]; this.#rows[row + bin] = sum; }
  }
}
