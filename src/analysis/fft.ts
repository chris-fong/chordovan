/** FFT of real signals. The length must be a power of two, at least 4. Results are overwritten by the next call. */
export class RealFft {
  readonly size: number;
  /** Bins 0 to size / 2. */
  readonly re: Float64Array;
  readonly im: Float64Array;
  readonly #zr: Float64Array;
  readonly #zi: Float64Array;
  readonly #cos: Float64Array;
  readonly #sin: Float64Array;
  readonly #order: Uint32Array;

  constructor(size: number) {
    if (size < 4 || (size & (size - 1)) !== 0) throw new RangeError(`FFT length must be a power of two, got ${size}`);
    this.size = size;
    const half = size / 2, bits = Math.log2(half);
    this.re = new Float64Array(half + 1); this.im = new Float64Array(half + 1);
    this.#zr = new Float64Array(half); this.#zi = new Float64Array(half);
    this.#cos = Float64Array.from({ length: half }, (_, k) => Math.cos((2 * Math.PI * k) / size));
    this.#sin = Float64Array.from({ length: half }, (_, k) => -Math.sin((2 * Math.PI * k) / size));
    this.#order = Uint32Array.from({ length: half }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  }

  /** Transforms x[from .. from + size), times `window` if given. */
  run(x: ArrayLike<number>, from = 0, window?: ArrayLike<number>): this {
    const half = this.size / 2, zr = this.#zr, zi = this.#zi, cos = this.#cos, sin = this.#sin;
    // even samples as the real part and odd as the imaginary part of a half-length transform
    for (let i = 0; i < half; i++) {
      const j = 2 * this.#order[i], a = x[from + j], b = x[from + j + 1];
      zr[i] = window ? a * window[j] : a; zi[i] = window ? b * window[j + 1] : b;
    }
    for (let span = 1; span < half; span *= 2) {
      const stride = half / span;                       // twiddle exp(-pi i k / span), read from the full-length table
      for (let k = 0; k < span; k++) {
        const wr = cos[k * stride], wi = sin[k * stride];
        for (let i = k; i < half; i += 2 * span) {
          const j = i + span, tr = zr[j] * wr - zi[j] * wi, ti = zr[j] * wi + zi[j] * wr;
          zr[j] = zr[i] - tr; zi[j] = zi[i] - ti; zr[i] += tr; zi[i] += ti;
        }
      }
    }
    this.re[0] = zr[0] + zi[0]; this.im[0] = 0; this.re[half] = zr[0] - zi[0]; this.im[half] = 0;
    for (let k = 1; k < half; k++) {
      const m = half - k, er = (zr[k] + zr[m]) / 2, ei = (zi[k] - zi[m]) / 2, or = (zi[k] + zi[m]) / 2, oi = (zr[m] - zr[k]) / 2;
      this.re[k] = er + or * cos[k] - oi * sin[k]; this.im[k] = ei + or * sin[k] + oi * cos[k];
    }
    return this;
  }
}

const cache = new Map<number, RealFft>();
export function rfftMag(x: Float32Array): Float32Array {
  let f = cache.get(x.length);
  if (!f) cache.set(x.length, (f = new RealFft(x.length)));
  f.run(x);
  return Float32Array.from(f.re, (r, k) => Math.hypot(r, f.im[k]));
}

/** Periodic Hann window. */
export const hann = (n: number): Float64Array => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
