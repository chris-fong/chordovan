const ENOUGH_S = 0.5, LEVEL = 1e-3, GAP_S = 0.1;

/**
 * Listens to the tab while the buffer is paused. The tab itself is muted by the capture, so sound that keeps arriving would be
 * lost: after half a second of it, something is playing after all.
 */
export class PausedSound {
  readonly #rate: number;
  #heard = 0;
  #quiet = 0;

  constructor(sampleRate: number) { this.#rate = sampleRate; }
  reset(): void { this.#heard = this.#quiet = 0; }

  /** True once sound has gone on long enough. Never allocates: runs on the audio thread. */
  hear(x: Float32Array | undefined): boolean {
    if (!x) return false;
    let top = 0;
    for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > top) top = v; }
    if (top > LEVEL) { this.#heard += x.length; this.#quiet = 0; } else if ((this.#quiet += x.length) > GAP_S * this.#rate) this.#heard = 0;
    return this.#heard >= ENOUGH_S * this.#rate;
  }
}
