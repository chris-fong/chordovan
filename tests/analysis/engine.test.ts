import v8 from 'node:v8';
import vm from 'node:vm';
import { expect, test } from 'vitest';
import { type ChordEvent, ChordEngine } from '../../src/analysis/engine.ts';
import { formatChord } from '../../src/analysis/names.ts';
import { loadLvcModel } from '../../src/model/lvcModel.ts';
import { type ChordModel, HEADS, type ModelFrames } from '../../src/model/models.ts';
import { chord, join, mix, note, SR } from '../synth.ts';

const STEP = SR / 4, C = 1, Am = 13 + 9, F = 6, G = 8;
interface Part { from: number; triad: number; bass: number }
/** Returns what the script says for each moment, whatever it is given. */
class Scripted implements ChordModel {
  pushed = 0; delay: Promise<void> | null = null;
  readonly #script: Part[];
  constructor(script: Part[]) { this.#script = script; }
  async run(_cqt: Float32Array, frames: number): Promise<ModelFrames> {
    const first = 1 + Math.floor(this.pushed / 512) - frames, heads = {} as Record<string, Float32Array>;
    for (const [h, w] of Object.entries(HEADS)) heads[h] = new Float32Array(frames * w).fill(0.05 / (w - 1));
    for (let f = 0; f < frames; f++) {
      const p = this.#script.findLast((q) => q.from <= ((first + f) * 512) / SR) ?? this.#script[0];
      heads.triad[f * 73 + p.triad] = 0.95; heads.bass[f * 13 + p.bass + 1] = 0.95;
      for (const h of ['seventh', 'ninth', 'eleventh', 'thirteenth'] as const) heads[h][f * HEADS[h]] = 0.95;
    }
    await this.delay;
    return { frames, ...heads } as unknown as ModelFrames;
  }
}
interface Seen extends ChordEvent { at: number; text: string }
async function play(x: Float32Array, model: ChordModel, engine = new ChordEngine(model)): Promise<Seen[]> {
  const out: Seen[] = [];
  for (let at = 0; at + STEP <= x.length; at += STEP) {
    engine.push(x.subarray(at, at + STEP)); if (model instanceof Scripted) model.pushed += STEP;
    for (const e of await engine.update()) out.push({ ...e, at: (at + STEP) / SR, text: formatChord(e.label, null) });
  }
  return out;
}
const bar = (bass: number, notes: number[], seconds = 2) => mix(note(bass, seconds, { amp: 0.15, decay: 3 }), chord(notes, seconds, { amp: 0.05, decay: 3 }));
const song = join(bar(36, [60, 64, 67]), bar(35, [59, 62, 67]), bar(33, [57, 60, 64]), bar(41, [57, 60, 65]), bar(41, [57, 60, 65]));
const script: Part[] = [{ from: 0, triad: C, bass: 0 }, { from: 2, triad: G, bass: 11 }, { from: 4, triad: Am, bass: 9 }, { from: 6, triad: F, bass: 5 }];

test('gives each chord once, slash included, at the right time', async () => {
  const seen = await play(song, new Scripted(script));
  expect(seen.map((e) => e.text)).toEqual(['C', 'G/B', 'Am', 'F']);
  seen.forEach((e, i) => expect(Math.abs(e.startSec - i * 2)).toBeLessThan(0.1));
  expect(new Set(seen.map((e) => e.id)).size).toBe(4);
});
test('every chord is ready within 1.45 s of when it starts', async () => {
  for (const e of await play(song, new Scripted(script))) expect(e.at - e.startSec).toBeLessThanOrEqual(1.45 + 512 / SR);
});
const lateBass = (after: number) => mix(bar(43, [59, 62, 67], 6).map((v, i) => (i < after * SR ? v : 0)), join(new Float32Array(Math.round(after * SR)), bar(35, [59, 62, 67], 6 - after)));
test('a bass that settles a moment after the chord names the whole chord', async () => {
  const seen = await play(lateBass(0.3), new Scripted([{ from: 0, triad: G, bass: 7 }, { from: 0.3, triad: G, bass: 11 }])), last = [...new Map(seen.map((e) => [e.id, e])).values()];
  expect(last.map((e) => e.text)).toEqual(['G/B']); expect(last[0].startSec).toBeLessThan(0.1);
});
test('a bass that moves under a held chord is a new chord', async () => {
  const seen = await play(lateBass(2), new Scripted([{ from: 0, triad: G, bass: 7 }, { from: 2, triad: G, bass: 11 }]));
  expect(seen.map((e) => [e.text, e.revised])).toEqual([['G', false], ['G/B', false]]); expect(Math.abs(seen[1].startSec - 2)).toBeLessThan(0.15);
});
test('a flash of another chord, shorter than any beat, is not shown', async () => {
  const seen = await play(join(bar(36, [60, 64, 67], 6)), new Scripted([{ from: 0, triad: C, bass: 0 }, { from: 3, triad: G, bass: 7 }, { from: 3.2, triad: C, bass: 0 }]));
  expect(seen.map((e) => e.text)).toEqual(['C']);
});
test('silence is no chord, whatever the model says', async () => {
  const seen = await play(join(bar(36, [60, 64, 67]), new Float32Array(SR * 4)), new Scripted([{ from: 0, triad: C, bass: 0 }]));
  expect(seen.map((e) => e.text)).toEqual(['C', 'N.C.']); expect(Math.abs(seen[1].startSec - 2)).toBeLessThan(0.3);
});
test('a skip throws away an answer that was already on its way', async () => {
  const model = new Scripted(script), engine = new ChordEngine(model);
  engine.push(song.subarray(0, SR * 3)); model.pushed = SR * 3;
  let release = () => {}; model.delay = new Promise((r) => { release = r; });
  const pending = engine.update(); engine.reset(); release();
  expect(await pending).toEqual([]);
  model.delay = null; model.pushed = 0;
  const seen = await play(song, model, engine);
  expect(seen[0]).toMatchObject({ text: 'C' }); expect(seen[0].startSec).toBeLessThan(0.1);
});
test('memory levels off once the short history is full', async () => {
  v8.setFlagsFromString('--expose_gc'); const gc = vm.runInNewContext('gc') as () => void;
  const minutes = async (engine: ChordEngine, model: Scripted, n: number) => { for (let i = 0; i < n * 240; i++) { engine.push(song.subarray((i % 36) * STEP, (i % 36 + 1) * STEP)); model.pushed += STEP; await engine.update(); } };
  const model = new Scripted(Array.from({ length: 400 }, (_, i) => ({ ...script[i % 4], from: i * 2 }))), engine = new ChordEngine(model);
  const used = () => { gc(); gc(); const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; };
  await minutes(engine, model, 2.5); const before = used();
  await minutes(engine, model, 2.5); expect(used() - before).toBeLessThan(500_000);          // three hours at this rate: under 40 MB
}, 30_000);
test('music tuned away from 440 Hz is followed', async () => {
  const cents = 35, x = join(...[[36, 60, 64, 67], [41, 57, 60, 65], [36, 60, 64, 67]].map(([b, ...n]) => mix(note(b, 2, { amp: 0.15, cents, decay: 3 }), chord(n, 2, { amp: 0.05, cents, decay: 3 }))));
  const engine = new ChordEngine(new Scripted([{ from: 0, triad: C, bass: 0 }])); await play(x, new Scripted([{ from: 0, triad: C, bass: 0 }]), engine);
  expect(Math.abs(engine.tuningCents - cents)).toBeLessThan(6);
});
test('key, tempo and place in the bar come along', async () => {
  const model = new Scripted(script), engine = new ChordEngine(model); await play(song, model, engine);
  expect(engine.key?.signature).toBe(0); expect(engine.readingAt(9).key?.signature).toBe(0);
  expect(engine.readingAt(1).key).toBeNull();                               // too early to know, and hindsight does not rewrite it
  expect(engine.readingAt(9)).toHaveProperty('bpm'); engine.reset(); expect(engine.key).toBeNull();
});
test('the real model hears C, G/B, Am, F', async () => {
  const seen = await play(song, await loadLvcModel(new URL('../../models/net0.onnx', import.meta.url)));
  console.log('real model:', seen.map((e) => `${e.startSec.toFixed(2)} ${e.text}${e.revised ? ' (revised)' : ''}`).join(' | '));
  // roots and bass only: a note still ringing from the chord before can add a 7th for a moment
  const names = seen.map((e) => formatChord(e.label && { ...e.label, quality: /^m/.test(e.label.quality) && e.label.quality !== 'maj7' && e.label.quality !== 'maj9' && e.label.quality !== 'maj' ? 'min' : 'maj' }, null));
  expect(names.filter((n, i) => n !== names[i - 1])).toEqual(['C', 'G/B', 'Am', 'F']);
}, 20_000);
