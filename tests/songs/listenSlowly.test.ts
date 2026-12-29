import { expect, test } from 'vitest';
import { type ChordModel, HEADS, type ModelFrames } from '../../src/model/models.ts';
import { listenSlowly } from '../../src/songs/listenSlowly.ts';

/** Says in its first bass value what it was shown in the first bin. */
class Echo implements ChordModel {
  looks: number[] = [];
  async run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    this.looks.push(frames);
    const out = { frames, ...Object.fromEntries(Object.entries(HEADS).map(([h, w]) => [h, new Float32Array(frames * w)])) } as unknown as ModelFrames;
    for (let f = 0; f < frames; f++) out.bass[f * 13] = cqt[f * 252];
    return out;
  }
}
for (const frames of [1000, 700, 100, 1]) test(`every one of ${frames} frames is heard once, in its place`, async () => {
  const cqt = new Float32Array(frames * 252); for (let f = 0; f < frames; f++) cqt[f * 252] = f;
  const model = new Echo(), out = await listenSlowly(model, cqt, frames);
  expect(out.frames).toBe(frames);
  for (let f = 0; f < frames; f++) expect(out.bass[f * 13]).toBeCloseTo(f === frames - 1 ? f : f + 0.25, 3);       // the mean of the frame and the one put between
  expect(model.looks.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(frames * 2); expect(Math.max(...model.looks)).toBeLessThanOrEqual(431);
});
