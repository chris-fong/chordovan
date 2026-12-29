import { CQT_BINS } from '../analysis/cqt.ts';
import { type ChordModel, HEADS, type ModelFrames } from '../model/models.ts';

/** Half speed. A look is as long as the model likes them, and its ends, where it hears worst, are left to the looks beside it. */
const SLOWER = 2, LOOK = 431, EDGE = 52;

/** What the model hears when a song is played to it at half speed, at the song's own pace. `cqt` has a row a frame. */
export async function listenSlowly(model: ChordModel, cqt: Float32Array, frames: number, on: () => void | Promise<void> = () => {}): Promise<ModelFrames> {
  const heads = Object.keys(HEADS) as (keyof typeof HEADS)[], out = { frames, ...Object.fromEntries(heads.map((h) => [h, new Float32Array(frames * HEADS[h])])) } as unknown as ModelFrames, long = frames * SLOWER;
  for (let done = 0, at = 0; done < long; at += LOOK - 2 * EDGE) {
    const from = Math.min(at, Math.max(0, long - LOOK)), n = Math.min(LOOK, long - from), look = new Float32Array(n * CQT_BINS);
    for (let r = 0; r < n; r++) {
      const place = (from + r) / SLOWER, a = Math.floor(place) * CQT_BINS, z = Math.min(frames - 1, Math.floor(place) + 1) * CQT_BINS, part = place % 1;
      for (let b = 0; b < CQT_BINS; b++) look[r * CQT_BINS + b] = (1 - part) * cqt[a + b] + part * cqt[z + b];
    }
    const m = await model.run(look, n), to = from + n >= long ? long : from + n - EDGE;
    for (const h of heads) for (let f = done, w = HEADS[h]; f < to; f++) for (let k = 0; k < w; k++) out[h][Math.floor(f / SLOWER) * w + k] += m[h][(f - from) * w + k] / SLOWER;
    done = to;
    await on();
  }
  return out;
}
