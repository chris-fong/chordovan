import { expect, test } from 'vitest';
import { loadLvcModel } from '../../src/model/lvcModel.ts';
import { AdaptiveModel, AveragedModel, type ChordModel, HEADS, type ModelFrames } from '../../src/model/models.ts';
import { fixture, fixtureIndex } from '../fixtures.ts';

const data = fixtureIndex('model').tuned, cqt = fixture(data.cqt) as Float32Array, frames = data.cqt.shape[0];
const net = (k: number) => loadLvcModel(new URL(`../../models/net${k}.onnx`, import.meta.url));

test('five networks averaged give the published model', async () => {
  const out = await new AveragedModel(await Promise.all([0, 1, 2, 3, 4].map(net))).run(cqt, frames);
  expect(out.frames).toBe(frames);
  for (const [name, width] of Object.entries(HEADS) as [keyof typeof HEADS, number][]) {
    const expected = fixture(data.heads[name]), got = out[name];
    expect(got.length).toBe(expected.length);
    for (let i = 0; i < got.length; i++) if (Math.abs(got[i] - expected[i]) > 1e-3) throw new Error(`${name}[${i}]: ${got[i]}, expected ${expected[i]}`);
    for (let f = 0; f < frames; f++) expect(got.subarray(f * width, (f + 1) * width).reduce((a, v) => a + v, 0)).toBeCloseTo(1, 4);
  }
});
test('refuses input of the wrong size', async () => { await expect((await net(0)).run(new Float32Array(251), 1)).rejects.toThrow(/252/); });

/** A model that takes a set time on a pretend clock. */
function timed(name: string, ms: () => number, log: string[]): ChordModel { return { run: async () => { log.push(name); clock += ms(); return { frames: 0 } as ModelFrames; } }; }
let clock = 0;
function adaptive(times: number[]) {
  const log: string[] = []; let i = 0;
  return { log, model: new AdaptiveModel(timed('full', () => times[i++], log), timed('small', () => 20, log), 250, () => clock) };
}
const runs = async (m: ChordModel, n: number) => { for (let i = 0; i < n; i++) await m.run(cqt, frames); };

test('stays on the full model while it is fast enough', async () => { const { log, model } = adaptive(Array(20).fill(200)); await runs(model, 20); expect(log).not.toContain('small'); });
test('one slow run changes nothing', async () => { const { model } = adaptive([100, 100, 900, 100, 100, 100, 900, 100, 100, 100]); await runs(model, 10); expect(model.usingSmall).toBe(false); });
test('moves to the small model when runs stay slow, and stays there', async () => {
  const { log, model } = adaptive(Array(20).fill(300)); await runs(model, 12);
  expect(log.indexOf('small')).toBe(5); expect(log.lastIndexOf('full')).toBe(4); expect(model.usingSmall).toBe(true);
});
test('a new song goes back to the full model', async () => { const { model } = adaptive(Array(20).fill(300)); await runs(model, 6); model.reset(); expect(model.usingSmall).toBe(false); });
