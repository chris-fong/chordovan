/**
 * A delay that can be paused without losing sound. Runs on the audio thread, so process() never allocates.
 * Frames are counted from construction or the last flush().
 */
export class DelayLine {
  readonly #ring: Float32Array[];
  readonly #size: number;
  readonly #delay: number;
  readonly #step: number;
  #written = 0;
  #read = 0;
  #ahead = 0;          // frames played past #read during a fade-out; heard again after resume
  #gain = 1;
  #paused = false;

  constructor(channels: number, delayFrames: number, fadeFrames: number) {
    this.#delay = delayFrames;
    this.#size = delayFrames + 1;
    this.#step = 1 / fadeFrames;
    this.#ring = Array.from({ length: channels }, () => new Float32Array(this.#size));
  }

  /** Frame now at the speakers. */
  get playedFrames(): number { return this.#read; }
  /** False while paused: input is dropped then, and must not be analysed either. */
  get accepting(): boolean { return !this.#paused; }

  process(input: Float32Array[], output: Float32Array[]): void {
    const frames = output[0].length, channels = this.#ring.length;
    for (let i = 0; i < frames; i++) {
      if (!this.#paused) {
        const w = this.#written++ % this.#size;
        for (let c = 0; c < channels; c++) this.#ring[c][w] = input[c]?.[i] ?? 0;
        this.#gain = Math.min(1, this.#gain + this.#step);
      } else this.#gain = Math.max(0, this.#gain - this.#step);

      const full = this.#written - this.#read > this.#delay - (this.#paused ? 1 : 0);
      const at = this.#read + this.#ahead, sound = full && this.#gain > 0 && at < this.#written;
      for (let c = 0; c < channels; c++) output[c][i] = sound ? this.#ring[c][at % this.#size] * this.#gain : 0;
      if (!full) continue;
      if (this.#paused) { if (sound) this.#ahead++; } else this.#read++;
    }
  }

  pause(): void { this.#paused = true; }

  resume(): void {
    this.#paused = false;
    this.#ahead = 0;
  }

  flush(): void {
    this.#written = this.#read = this.#ahead = 0;
    this.#gain = 1;
    this.#paused = false;
  }
}
