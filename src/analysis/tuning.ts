import type { Peak } from './peaks.ts';

const LOW_HZ = 110, HIGH_HZ = 2000, MIN_SECONDS = 1, SPREAD = 5, KEEP = 0.997;

/**
 * How far the music sits from A = 440 Hz. Collects each peak's distance from its nearest semitone on a circle of
 * 100 cents and takes the most common one, so harmonics that are naturally out of tune do not pull the answer.
 */
export class TuningEstimator {
  readonly #circle = new Float64Array(100);
  readonly #step: number;
  #seconds = 0;

  constructor(secondsPerPush = 1024 / 22050) { this.#step = secondsPerPush; }

  push(peaks: Peak[]): void {
    let heard = false;
    for (const { freq, amp } of peaks) {
      if (freq < LOW_HZ || freq > HIGH_HZ) continue;
      if (!heard) { heard = true; for (let i = 0; i < 100; i++) this.#circle[i] *= KEEP; }
      const cents = 1200 * Math.log2(freq / 440), at = ((cents % 100) + 100) % 100, low = Math.floor(at), part = at - low;
      this.#circle[low % 100] += amp * (1 - part); this.#circle[(low + 1) % 100] += amp * part;
    }
    if (heard) this.#seconds += this.#step;
  }

  /** -50 to 50, or null until a second of tonal sound has been heard. */
  get cents(): number | null {
    if (this.#seconds < MIN_SECONDS) return null;
    let best = 0, top = -1;
    const smooth = Float64Array.from({ length: 100 }, (_, c) => {
      let sum = 0;
      for (let d = -3 * SPREAD; d <= 3 * SPREAD; d++) sum += this.#circle[(c + d + 100) % 100] * Math.exp(-0.5 * (d / SPREAD) ** 2);
      if (sum > top) { top = sum; best = c; }
      return sum;
    });
    const a = smooth[(best + 99) % 100], c = smooth[(best + 1) % 100], cents = best + (a - c) / (2 * (a - 2 * top + c));
    return cents > 50 ? cents - 100 : cents;
  }
}
