const SILENT_MS = 10_000, GONE_MS = 5_000, SLEEP_GAP_MS = 4_000;

/** Notices a site that hands over silence, and a stream that has stopped. Times are in ms; check() runs once a second. */
export class CaptureWatch {
  /** True only when the page says it is playing. */
  playing = false;
  #lastBlock: number;
  #lastSound: number;
  #lastCheck: number;

  constructor(now: number) { this.#lastBlock = this.#lastSound = this.#lastCheck = now; }

  block(samples: Float32Array, now: number): void {
    this.#lastBlock = now;
    if (!this.playing || samples.some((v) => v !== 0)) this.#lastSound = now;
  }

  check(now: number): 'blocked' | 'gone' | null {
    if (now - this.#lastCheck > SLEEP_GAP_MS) this.#lastBlock = this.#lastSound = now;   // the computer slept
    this.#lastCheck = now;
    if (now - this.#lastBlock >= GONE_MS) return 'gone';
    return this.playing && now - this.#lastSound >= SILENT_MS ? 'blocked' : null;
  }
}
