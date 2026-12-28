import { expect, test } from 'vitest';
import { ChordEngine } from '../../src/analysis/engine.ts';
import { formatChord } from '../../src/analysis/names.ts';
import { type ChordModel, HEADS, type ModelFrames } from '../../src/model/models.ts';
import { READ_WINDOW_S, readSong } from '../../src/songs/readSong.ts';
import { groove } from '../groove.ts';
import { SR } from '../synth.ts';

// The groove's own chords, C F G Am, one a bar: triad and bass as the model would name them
const PROGRESSION: [triad: number, bass: number][] = [[1, 0], [6, 5], [8, 7], [22, 9]];
class Knows implements ChordModel {
  pushed = 0; runs = 0;
  readonly #downs: number[];
  constructor(downs: number[]) { this.#downs = downs; }
  async run(_cqt: Float32Array, frames: number): Promise<ModelFrames> {
    this.runs++;
    const first = 1 + Math.floor(this.pushed / 512) - frames, heads = {} as Record<string, Float32Array>;
    for (const [h, w] of Object.entries(HEADS)) heads[h] = new Float32Array(frames * w).fill(0.05 / (w - 1));
    for (let f = 0; f < frames; f++) {
      const bar = Math.max(0, this.#downs.findLastIndex((d) => d <= ((first + f) * 512) / SR)), [triad, bass] = PROGRESSION[bar % 4];
      heads.triad[f * 73 + triad] = 0.95; heads.bass[f * 13 + bass + 1] = 0.95;
      for (const h of ['seventh', 'ninth', 'eleventh', 'thirteenth'] as const) heads[h][f * HEADS[h]] = 0.95;
    }
    return { frames, ...heads } as unknown as ModelFrames;
  }
}
const read = async (g: ReturnType<typeof groove>, audio = g.audio, on?: (share: number) => void) => {
  const model = new Knows(g.downbeats), engine = new (class extends ChordEngine { override push(x: Float32Array): void { model.pushed += x.length; super.push(x); } })(model, 600, READ_WINDOW_S);
  return { model, song: await readSong(engine, audio, on) };
};

test('a whole song is read at once: chords, bars, tempo and key, each at its place', async () => {
  const g = groove(Array(36).fill({ beats: 4 }), 120), said: number[] = [], { song, model } = await read(g, g.audio, (s) => said.push(s));
  expect(song.from).toBe(0); expect(song.to).toBeCloseTo(g.audio.length / SR, 1);
  expect(song.chords.map((c) => formatChord(c.label, null)).filter((c) => c !== 'N.C.').slice(0, 8)).toEqual(['C', 'F', 'G', 'Am', 'C', 'F', 'G', 'Am']);
  const real = song.chords.filter((c) => c.label); expect(real.length).toBe(36); real.forEach((c, i) => expect(Math.abs(c.startSec - g.downbeats[i])).toBeLessThan(0.12));
  const firsts = song.beats.filter((b) => b.at === 0 && b.t < g.beats.at(-1)!); expect(firsts.length).toBe(36); firsts.forEach((b, i) => expect(Math.abs(b.t - g.downbeats[i])).toBeLessThan(0.06));
  expect(new Set(song.readings.map((r) => r.bpm))).toEqual(new Set([120])); expect(new Set(song.readings.map((r) => `${r.meter?.beats}/${r.meter?.unit}`))).toEqual(new Set(['4/4']));
  expect(new Set(song.readings.map((r) => r.key?.key?.tonic))).toEqual(new Set([0]));
  expect(model.runs).toBeLessThan(14);                               // a few long looks, not one every quarter second
  expect(said.at(-1)).toBe(1); expect([...said].sort((a, b) => a - b)).toEqual(said);
});
test('a new tempo and a new time signature are written on the very beat they start', async () => {
  const until = groove(Array(16).fill({ beats: 4 }), 120), at = until.downbeats[15] + 2, g = groove([...Array(32).fill({ beats: 4 }), ...Array(12).fill({ beats: 3 })], (t) => (t < at - 0.01 ? 120 : 150)), { song } = await read(g);
  const tempo = song.readings.find((r) => r.bpm === 150)!, meter = song.readings.find((r) => r.meter?.beats === 3)!;
  expect(Math.abs(tempo.t - g.downbeats[16])).toBeLessThan(0.04); expect(Math.abs(meter.t - g.downbeats[32])).toBeLessThan(0.04);
});
test('every moment of the song has its fingerprint, so that it is recognised elsewhere', async () => {
  const g = groove(Array(12).fill({ beats: 4 }), 120), { song } = await read(g); expect(song.prints.length).toBeGreaterThan(((g.audio.length / SR) - 0.6) * (22050 / 1024));
});
test('silence has no chords, bars or tempo', async () => {
  const g = groove(Array(4).fill({ beats: 4 }), 120), { song } = await read(g, new Float32Array(SR * 12));
  expect(song.chords.filter((c) => c.label)).toEqual([]); expect(song.beats).toEqual([]); expect(song.readings.every((r) => r.bpm === null && r.meter === null)).toBe(true);
});
