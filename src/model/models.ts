/** Probabilities, row by row, one row per frame. */
export interface ModelFrames {
  frames: number;
  /** none, then maj, min, sus4, sus2, dim, aug on 12 roots from C */
  triad: Float32Array;
  /** none, then C to B */
  bass: Float32Array;
  /** none, maj7, b7, bb7 */
  seventh: Float32Array;
  /** none, 9, #9, b9 */
  ninth: Float32Array;
  /** none, 11, #11 */
  eleventh: Float32Array;
  /** none, 13, b13 */
  thirteenth: Float32Array;
}
export const HEADS = { triad: 73, bass: 13, seventh: 4, ninth: 4, eleventh: 3, thirteenth: 3 } as const;
const NAMES = Object.keys(HEADS) as (keyof typeof HEADS)[];

export interface ChordModel { run(cqt: Float32Array, frames: number): Promise<ModelFrames> }

/** The full model: several networks at once, averaged. */
export class AveragedModel implements ChordModel {
  readonly #parts: ChordModel[];
  constructor(parts: ChordModel[]) { this.#parts = parts; }

  async run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    const all = await Promise.all(this.#parts.map((p) => p.run(cqt, frames))), n = all.length;
    const mean = (h: keyof typeof HEADS) => all[0][h].map((_, i) => { let sum = 0; for (const a of all) sum += a[h][i]; return sum / n; });
    return { frames, ...(Object.fromEntries(NAMES.map((h) => [h, mean(h)])) as Omit<ModelFrames, 'frames'>) };
  }
}

const RECENT = 3, SLOW_FOR_MS = 3000, TRIAL_MS = 1000, RETRY_MS = 60_000, RETRY_MAX_MS = 480_000;

/**
 * Uses the full model unless this computer cannot keep up for a few seconds on end, or the model fails. Then the small one
 * takes over, and the full one is tried again later: after a minute at first, then less and less often.
 */
export class AdaptiveModel implements ChordModel {
  readonly #full: ChordModel;
  readonly #small: ChordModel;
  readonly #limit: number;
  readonly #now: () => number;
  #times: number[] = [];
  #slowSince: number | null = null;
  #smallUntil: number | null = null;
  #wait = RETRY_MS;
  #backAt = -Infinity;                       // when the full model last came back on trial

  constructor(full: ChordModel, small: ChordModel, limitMs = 250, now: () => number = () => performance.now()) {
    this.#full = full; this.#small = small; this.#limit = limitMs; this.#now = now;
  }

  get usingSmall(): boolean { return this.#smallUntil !== null; }
  /** For a new song or after a skip: a fresh start with the full model. */
  reset(): void { this.#times = []; this.#slowSince = this.#smallUntil = null; this.#wait = RETRY_MS; this.#backAt = -Infinity; }

  async run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    const began = this.#now();
    if (this.#smallUntil !== null) {
      if (began < this.#smallUntil) return this.#small.run(cqt, frames);
      this.#smallUntil = null; this.#backAt = began;
    }
    let out: ModelFrames;
    try { out = await this.#full.run(cqt, frames); } catch { this.#stepDown(); return this.#small.run(cqt, frames); }
    const now = this.#now();
    this.#times = [...this.#times, now - began].slice(-RECENT);
    const slow = this.#times.length === RECENT && [...this.#times].sort((a, b) => a - b)[RECENT >> 1] > this.#limit;
    if (!slow) { this.#slowSince = null; if (now - this.#backAt > RETRY_MS) this.#wait = RETRY_MS; return out; }
    this.#slowSince ??= now;
    if (now - this.#slowSince >= (this.#wait > RETRY_MS ? TRIAL_MS : SLOW_FOR_MS)) this.#stepDown();
    return out;
  }

  #stepDown(): void {
    this.#smallUntil = this.#now() + this.#wait; this.#wait = Math.min(2 * this.#wait, RETRY_MAX_MS); this.#times = []; this.#slowSince = null;
  }
}
