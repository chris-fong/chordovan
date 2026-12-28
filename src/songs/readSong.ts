import { type ChordEngine, LOOKAHEAD_S } from '../analysis/engine.ts';
import { CQT_SR } from '../analysis/cqt.ts';
import { quantize } from '../analysis/quantize.ts';
import { settleBass } from '../analysis/settleBass.ts';
import type { ChordEvent } from '../analysis/engine.ts';
import { type Piece, readingsOf } from './songMap.ts';

/** How much the model looks at in one go when the whole song is there, and how much of it is overlap. */
export const READ_WINDOW_S = 10;
const KEY_NEAR_S = 1.2, OVERLAP_S = 2, CHUNK = CQT_SR / 2;

/**
 * Reads a whole song at once, far faster than it plays: tempo and beats first, then the chords, then the bars, key and time
 * signature, each judged by everything there is. `x` is mono sound at 22.05 kHz; `engine` must be new; a window of
 * READ_WINDOW_S makes it quick. `on` hears how far it is, 0 to 1.
 */
export async function readSong(engine: ChordEngine, x: Float32Array, on: (share: number) => void = () => {}): Promise<Piece> {
  const length = x.length / CQT_SR, events = new Map<number, ChordEvent>(), prints: number[] = [];
  engine.prepare(x);
  // a little silence at the end lets the last chord settle
  const all = new Float32Array(x.length + Math.ceil(2 * LOOKAHEAD_S * CQT_SR)); all.set(x);
  const step = Math.floor((engine.windowS - LOOKAHEAD_S - OVERLAP_S) * CQT_SR);
  for (let at = 0; at < all.length; at += step) {
    const end = Math.min(all.length, at + step);
    for (let i = at; i < end; i += CHUNK) engine.push(all.subarray(i, Math.min(end, i + CHUNK)));
    prints.push(...engine.takePrints());
    for (const e of await engine.update()) events.set(e.id, e);
    on(end / all.length);
  }
  engine.conclude();
  const readings = readingsOf(engine, 0, length).map((r) => ({ ...r }));
  // a new key starts with a bar: move the change to the nearest beat 1
  for (let i = 1; i < readings.length; i++) {
    const r = readings[i], was = readings[i - 1]; if (JSON.stringify(r.key) === JSON.stringify(was.key) || r.bpm !== was.bpm || r.meter !== was.meter) continue;
    const near = engine.beatsFrom(r.t - KEY_NEAR_S).filter((b) => b.at === 0 && b.t < r.t + KEY_NEAR_S).sort((a, b) => Math.abs(a.t - r.t) - Math.abs(b.t - r.t))[0];
    if (near && near.t > was.t && near.t < (readings[i + 1]?.t ?? length)) r.t = near.t;
  }
  // before the first beat and the first sure key, what the song turns out to be in
  const first = <K extends 'key' | 'bpm' | 'meter'>(k: K): (typeof readings)[number][K] => readings.find((r) => r[k] !== null)?.[k] ?? null;
  for (const k of ['key', 'bpm', 'meter'] as const) { const v = first(k); for (const r of readings) { if (r[k] !== null) break; Object.assign(r, { [k]: v }); } }
  const within = <T extends { startSec: number }>(list: T[]): T[] => list.filter((c) => c.startSec < length);
  const beats = engine.beatsFrom(0).filter((b) => b.t < length);
  return {
    from: 0, to: length, prints: Uint32Array.from(prints), readings,
    beats,
    chords: quantize(within(settleBass([...events.values()], Infinity)), beats).map(({ startSec, label }) => ({ startSec, label })),
  };
}
