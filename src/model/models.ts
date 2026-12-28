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

const RECENT = 5;

/** Uses the full model until this computer proves too slow for it, then the small one for the rest of the song. */
export class AdaptiveModel implements ChordModel {
  readonly #full: ChordModel;
  readonly #small: ChordModel;
  readonly #limit: number;
  readonly #now: () => number;
  #times: number[] = [];
  #slow = false;

  constructor(full: ChordModel, small: ChordModel, limitMs = 250, now: () => number = () => performance.now()) {
    this.#full = full; this.#small = small; this.#limit = limitMs; this.#now = now;
  }

  get usingSmall(): boolean { return this.#slow; }
  reset(): void { this.#slow = false; this.#times = []; }

  async run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    if (this.#slow) return this.#small.run(cqt, frames);
    const t = this.#now(), out = await this.#full.run(cqt, frames);
    this.#times = [...this.#times, this.#now() - t].slice(-RECENT);
    this.#slow = this.#times.length === RECENT && [...this.#times].sort((a, b) => a - b)[RECENT >> 1] > this.#limit;
    return out;
  }
}
