import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CQT_BINS, CQT_HOP, StreamingCqt } from '../../src/analysis/cqt.ts';
import { loadLvcModel } from '../../src/model/lvcModel.ts';
import { fixture, fixtureIndex } from '../fixtures.ts';

const data = fixtureIndex('model');
const cases: [string, Float32Array, Float32Array, number][] = ['tuned', 'sharp'].map((k) => [k, fixture(data[k].input) as Float32Array, fixture(data[k].cqt) as Float32Array, data[k].cents]);
const song = new URL('../../audio/fixture-song.bin', import.meta.url);
if (existsSync(song)) {
  const read = (u: URL) => { const b = readFileSync(u); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  cases.push(['real song', read(song), read(new URL('../../audio/fixture-song-cqt.bin', import.meta.url)), 0]);
}
/** All frames, taken once their future is known, as the live engine sees them. */
function all(x: Float32Array, cents: number, block = 5512): Float32Array {
  const cqt = new StreamingCqt(cents, 5), frames = 1 + Math.floor(x.length / CQT_HOP), out = new Float32Array(frames * CQT_BINS);
  for (let at = 0; at < x.length; at += block) {
    cqt.push(x.subarray(at, at + block));
    const w = cqt.window(200);
    for (let f = 0; f < w.frames; f++) if (w.firstFrame + f < frames) out.set(w.data.subarray(f * CQT_BINS, (f + 1) * CQT_BINS), (w.firstFrame + f) * CQT_BINS);
  }
  return out;
}
const correlation = (a: Float32Array, b: Float32Array) => {
  const n = a.length, ma = a.reduce((s, v) => s + v / n, 0), mb = b.reduce((s, v) => s + v / n, 0); let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
};
const best = (row: Float32Array) => row.reduce((b, v, i) => (v > row[b] ? i : b), 0);

describe.each(cases)('%s', (_name, x, reference, cents) => {
  const mine = all(x, cents);
  test('matches librosa', () => { expect(mine.length).toBe(reference.length); expect(correlation(mine, reference)).toBeGreaterThan(0.999); });
  test('gives the model the same triads', async () => {
    const model = await loadLvcModel(new URL('../../models/net0.onnx', import.meta.url)), frames = mine.length / CQT_BINS;
    const a = await model.run(mine, frames), b = await model.run(reference, frames);
    let same = 0;
    for (let f = 0; f < frames; f++) same += +(best(a.triad.subarray(f * 73, f * 73 + 73)) === best(b.triad.subarray(f * 73, f * 73 + 73)));
    expect(same / frames).toBeGreaterThanOrEqual(0.99);
  });
});
test('a quarter second of new audio takes at most 60 ms', () => {
  const cqt = new StreamingCqt(0, 6), x = cases[0][1], times: number[] = [];
  for (let i = 0; i < 40; i++) { const at = (i * 5512) % (x.length - 5512), t = performance.now(); cqt.push(x.subarray(at, at + 5512)); cqt.window(216); times.push(performance.now() - t); }
  times.sort((a, b) => a - b); console.log(`model input: median ${times[20].toFixed(1)} ms, p95 ${times[37].toFixed(1)} ms`);
  expect(times[37]).toBeLessThan(60);
});
