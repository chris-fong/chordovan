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
const EVERY = 250;                                                     // the engine asks four times a second
/** Full runs take what `ms` says at each moment; the clock also moves on between runs. */
function changing(ms: (now: number) => number) {
  const log: string[] = []; clock = 0;
  const model = new AdaptiveModel(timed('full', () => ms(clock), log), timed('small', () => 20, log), 250, () => clock);
  return { log, model, until: async (t: number) => { while (clock < t) { const began = clock; await model.run(cqt, frames); clock = Math.max(clock, began + EVERY); } } };
}
test('a slow second or two changes nothing', async () => { const { model, until } = changing((t) => (t > 5000 && t < 7000 ? 600 : 100)); await until(15_000); expect(model.usingSmall).toBe(false); });
test('about three slow seconds move it to the small model', async () => { const { model, until } = changing(() => 300); await until(2_500); expect(model.usingSmall).toBe(false); await until(6_000); expect(model.usingSmall).toBe(true); });
test('it returns to the full model once the computer is free again', async () => { const { model, until } = changing((t) => (t < 20_000 ? 400 : 100)); await until(15_000); expect(model.usingSmall).toBe(true); await until(100_000); expect(model.usingSmall).toBe(false); });
test('on a slow computer it tries again less and less often', async () => {
  const { log, model, until } = changing(() => 400); await until(600_000); expect(model.usingSmall).toBe(true);
  expect(log.filter((n) => n === 'full').length).toBeLessThan(40);
});
test('a skip or a new song goes back to the full model', async () => { const { model, until } = changing(() => 300); await until(6_000); expect(model.usingSmall).toBe(true); model.reset(); expect(model.usingSmall).toBe(false); });
test('if the full model fails, the small one answers; if both fail, so does the answer', async () => {
  const broken: ChordModel = { run: () => Promise.reject(new Error('no memory')) }, log: string[] = [], model = new AdaptiveModel(broken, timed('small', () => 20, log), 250, () => clock);
  await model.run(cqt, frames); expect(log).toEqual(['small']); expect(model.usingSmall).toBe(true);
  await expect(new AdaptiveModel(broken, broken).run(cqt, frames)).rejects.toThrow('no memory');
});
