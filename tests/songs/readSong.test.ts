import { expect, test } from 'vitest';
import { formatChord } from '../../src/analysis/names.ts';
import { type ChordModel, HEADS, type ModelFrames } from '../../src/model/models.ts';
import { LOOK_EVERY_S, readSong } from '../../src/songs/readSong.ts';
import { groove } from '../groove.ts';
import { SR } from '../synth.ts';

// The groove's own chords, C F G Am, one a bar: triad and bass as the model would name them
const PROGRESSION: [triad: number, bass: number][] = [[1, 0], [6, 5], [8, 7], [22, 9]];
class Knows implements ChordModel {
  runs = 0;
  /** How much of the third the model hears under its F, whose bass it still calls F. */
  third = 0;
  /** Whether that F is an F7. */
  seventh = false;
  readonly #downs: number[];
  readonly #sec: number;
  readonly #wrong: (bar: number) => boolean;
  constructor(downs: number[], sec: number, wrong: (bar: number) => boolean) { this.#downs = downs; this.#sec = sec; this.#wrong = wrong; }
  async run(_cqt: Float32Array, frames: number): Promise<ModelFrames> {
    this.runs++;
    const pushed = Math.min(Math.round(this.#sec * SR) + Math.ceil(2.4 * SR), this.runs * Math.floor(LOOK_EVERY_S * SR)), first = 1 + Math.floor(pushed / 512) - frames, heads = {} as Record<string, Float32Array>;
    for (const [h, w] of Object.entries(HEADS)) heads[h] = new Float32Array(frames * w).fill(0.05 / (w - 1));
    for (let f = 0; f < frames; f++) {
      const t = ((first + f) * 512) / SR, bar = Math.max(0, this.#downs.findLastIndex((d) => d <= t)), [triad, bass] = this.#wrong(bar) && t > this.#downs[bar] + 1 ? [3, 2] : PROGRESSION[bar % 4];
      heads.triad[f * 73 + triad] = 0.95; heads.bass[f * 13 + bass + 1] = 0.95; if (this.third && triad === 6) heads.bass[f * 13 + 1 + 9] = this.third;
      for (const h of ['seventh', 'ninth', 'eleventh', 'thirteenth'] as const) heads[h][f * HEADS[h]] = 0.95;
      if (this.seventh && triad === 6) { heads.seventh[f * 4] = 0.02; heads.seventh[f * 4 + 2] = 0.95; }
    }
    return { frames, ...heads } as unknown as ModelFrames;
  }
}
const read = async (g: ReturnType<typeof groove>, audio = g.audio, on?: (share: number) => void, wrong: (bar: number) => boolean = () => false, third = 0, seventh = false) => {
  const model = new Knows(g.downbeats, audio.length / SR, wrong); model.third = third; model.seventh = seventh; return { model, song: await readSong(model, audio, on) };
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
test('half a bar misheard in one round is put right by the other rounds', async () => {
  const g = groove(Array(48).fill({ beats: 4 }), 120), { song } = await read(g, g.audio, undefined, (bar) => bar === 21);
  const names = song.chords.filter((c) => c.label && c.startSec > g.downbeats[20] - 0.1 && c.startSec < g.downbeats[24] - 0.1).map((c) => formatChord(c.label, null)); expect(names).toEqual(['C', 'F', 'G', 'Am']);
});
/** The same music with an A in the bass under every F. */
const overA = (g: ReturnType<typeof groove>): Float32Array => {
  const x = g.audio.slice();
  g.downbeats.forEach((d, bar) => { if (bar % 4 === 1) for (let i = Math.round(d * SR), end = Math.round((g.downbeats[bar + 1] ?? d + 2) * SR); i < end && i < x.length; i++) x[i] += 0.4 * Math.sin((2 * Math.PI * 55 * i) / SR) + 0.3 * Math.sin((2 * Math.PI * 110 * i) / SR); });
  return x;
};
const four = async (g: ReturnType<typeof groove>, x: Float32Array, third: number, seventh = false): Promise<string[]> => (await read(g, x, undefined, undefined, third, seventh)).song.chords.filter((c) => c.label).map((c) => formatChord(c.label, null)).slice(0, 4);
test('a third the model hears under a louder root is the bass when it is really there, not on a hint alone', async () => {
  const g = groove(Array(24).fill({ beats: 4 }), 120);
  expect(await four(g, overA(g), 0.4)).toEqual(['C', 'F/A', 'G', 'Am']); expect(await four(g, g.audio, 0.4)).toEqual(['C', 'F', 'G', 'Am']); expect(await four(g, overA(g), 0.0001)).toEqual(['C', 'F', 'G', 'Am']);
}, 20_000);
test('the same goes for a chord with a seventh', async () => {
  const g = groove(Array(24).fill({ beats: 4 }), 120); expect(await four(g, g.audio, 0.1, true)).toEqual(['C', 'F7', 'G', 'Am']); expect(await four(g, overA(g), 0.4, true)).toEqual(['C', 'F7/A', 'G', 'Am']);
}, 20_000);
test('the song is there after the first look, and the second, at half speed, adds a chord of one beat', async () => {
  const g = groove(Array(24).fill({ beats: 4 }), 120), frames = Math.floor(g.audio.length / 512), first = new Knows(g.downbeats, g.audio.length / SR, () => false);
  let looks = -1, early: string[] = [];                                   // -1 until the first look is over
  const names = (chords: { startSec: number; label: Parameters<typeof formatChord>[0] }[]) => chords.filter((c) => c.label && c.startSec > g.downbeats[8] - 0.1 && c.startSec < g.downbeats[12] - 0.1).map((c) => formatChord(c.label, null));
  const model: ChordModel = { run: async (cqt, n) => {
    if (looks < 0) return first.run(cqt, n);
    const from = Math.min(looks++ * (431 - 104), Math.max(0, frames * 2 - 431)), out = { frames: n, ...Object.fromEntries(Object.entries(HEADS).map(([h, w]) => [h, new Float32Array(n * w).fill(0.05 / (w - 1))])) } as unknown as ModelFrames;
    for (let f = 0; f < n; f++) {
      const t = ((from + f) / 2) * 512 / SR, bar = Math.max(0, g.downbeats.findLastIndex((d) => d <= t)), [triad, bass] = bar % 4 === 1 && t > g.downbeats[bar] + 1.5 ? [8, 7] : PROGRESSION[bar % 4];
      out.triad[f * 73 + triad] = 0.95; out.bass[f * 13 + bass + 1] = 0.95; for (const h of ['seventh', 'ninth', 'eleventh', 'thirteenth'] as const) out[h][f * HEADS[h]] = 0.95;
    }
    return out;
  } };
  const C = PROGRESSION[2]; PROGRESSION[2] = [10, 9];                     // C F A Am: the G is not next to another G
  try {
    const song = await readSong(model, g.audio, undefined, (s) => { early = names(s.chords); looks = 0; });
    expect(early).toEqual(['C', 'F', 'A', 'Am']); expect(names(song.chords)).toEqual(['C', 'F', 'G', 'A', 'Am']);
    expect(song.chords.find((c) => c.startSec > g.downbeats[9] + 1)!.startSec).toBeCloseTo(g.downbeats[9] + 1.5, 1);
  } finally { PROGRESSION[2] = C; }
});
test('every moment of the song has its fingerprint, so that it is recognised elsewhere', async () => {
  const g = groove(Array(12).fill({ beats: 4 }), 120), { song } = await read(g); expect(song.prints.length).toBeGreaterThan(((g.audio.length / SR) - 0.6) * (22050 / 1024));
});
test('silence has no chords, bars or tempo', async () => {
  const g = groove(Array(4).fill({ beats: 4 }), 120), { song } = await read(g, new Float32Array(SR * 12));
  expect(song.chords.filter((c) => c.label)).toEqual([]); expect(song.beats).toEqual([]); expect(song.readings.every((r) => r.bpm === null && r.meter === null)).toBe(true);
});
