const STOP_DB = 80, TRANSITION = 0.15;       // full rejection from the new Nyquist, transition 15% of it below

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
function bessel0(x: number): number {
  let sum = 1, term = 1;
  for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; }
  return sum;
}

/** Changes the sample rate downwards: a Kaiser-windowed low-pass FIR, evaluated only where output is needed. */
export class Resampler {
  readonly #up: number;
  readonly #down: number;
  readonly #taps: number;
  readonly #phases: Float64Array[];
  #tail: Float32Array;
  #phase = 0;
  #skip = 0;          // input samples before the next output

  constructor(inRate: number, outRate: number) {
    const g = gcd(inRate, outRate), up = (this.#up = outRate / g), down = (this.#down = inRate / g);
    if (up > down) throw new RangeError(`cannot raise the rate from ${inRate} to ${outRate}`);
    const nyquist = outRate / 2 / inRate, width = nyquist * TRANSITION, cutoff = nyquist - width / 2;
    const taps = (this.#taps = up === down ? 1 : Math.ceil((STOP_DB - 8) / (2.285 * 2 * Math.PI * width)) + 1), beta = 0.1102 * (STOP_DB - 8.7);
    this.#phases = Array.from({ length: up }, (_, p) => {
      if (up === down) return new Float64Array([1]);
      const h = new Float64Array(taps);
      let sum = 0;
      for (let i = 0; i < taps; i++) {
        const x = i + p / up - taps / 2, edge = (2 * x) / taps;
        const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
        sum += h[i] = Math.abs(edge) > 1 ? 0 : (sinc * bessel0(beta * Math.sqrt(1 - edge * edge))) / bessel0(beta);
      }
      return h.map((v) => v / sum);
    });
    this.#tail = new Float32Array(taps - 1);
  }

  push(x: Float32Array): Float32Array {
    const taps = this.#taps, joined = new Float32Array(taps - 1 + x.length), out: number[] = [];
    joined.set(this.#tail); joined.set(x, taps - 1);
    let at = this.#skip;
    while (at < x.length) {
      const h = this.#phases[this.#phase], end = at + taps - 1;
      let sum = 0;
      for (let i = 0; i < taps; i++) sum += h[i] * joined[end - i];
      out.push(sum);
      this.#phase += this.#down; at += Math.floor(this.#phase / this.#up); this.#phase %= this.#up;
    }
    this.#skip = at - x.length;
    this.#tail = joined.slice(joined.length - (taps - 1));
    return Float32Array.from(out);
  }
}
