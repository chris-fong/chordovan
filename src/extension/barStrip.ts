import type { BeatInBar } from '../analysis/rhythm.ts';

/** One bar as fractions of its width: beats, places where chords really change, and the moment being heard. */
export interface BarStrip { id: string; ticks: { x: number; kind: 'first' | 'beat' | 'minor' }[]; marks: number[]; head: number }

export function barStrip(beats: BeatInBar[], chordStarts: number[], sec: number): BarStrip | null {
  const now = beats.findLastIndex((b) => b.t <= sec), b = beats[now];
  if (!b) return null;
  const compound = b.unit === 8 && b.beats % 3 === 0 && b.beats > 3, pulses = compound ? b.beats / 3 : b.beats;
  const length = (i: number): number => (beats[i + 1]?.t ?? NaN) - beats[i].t || (i > 0 ? beats[i].t - beats[i - 1].t : 0.5);
  if (sec - b.t > 2 * length(now)) return null;
  const place = (t: number): number | null => { const i = beats.findLastIndex((q) => q.t <= t + 0.02); return i < 0 || beats[i].bar !== b.bar ? null : (beats[i].at + Math.max(0, t - beats[i].t) / length(i)) / pulses; };
  const marks = chordStarts.map(place).filter((x): x is number => x !== null && x < 1), steps = compound ? b.beats : pulses;
  return {
    id: `${b.bar}|${b.beats}/${b.unit}|${marks.map((m) => m.toFixed(2))}`, marks, head: Math.min(1, (b.at + (sec - b.t) / length(now)) / pulses),
    ticks: Array.from({ length: steps }, (_, k) => ({ x: k / steps, kind: k === 0 ? 'first' : compound && k % 3 ? 'minor' : 'beat' })),
  };
}

/** Which way a pendulum hangs, -1 to 1: at one end on every beat, at the other on the next. Null where there is no beat. */
export function swingAt(beats: BeatInBar[], sec: number): number | null {
  const i = beats.findLastIndex((b) => b.t <= sec), b = beats[i], next = beats[i + 1];
  if (!b || !next || next.t - b.t > 2) return null;
  const way = (b.bar * b.beats + b.at) % 2 ? -1 : 1;
  return way * Math.cos((Math.PI * (sec - b.t)) / (next.t - b.t));
}
