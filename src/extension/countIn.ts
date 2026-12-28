import type { BeatInBar } from '../analysis/rhythm.ts';

/** Clicks before the song and the one it starts on: how long before the start each falls, and whether it is a beat 1. `from` is where the song starts. */
export interface CountIn { from: number; lengthS: number; clicks: { before: number; first: boolean }[] }
const ON_IT_S = 0.05;

/**
 * Counts whole bars into the song. From the middle of a bar it goes back to that bar's first beat, so that the count ends
 * where a player expects it; before the first beat the song's own count is run backwards.
 */
export function countIn(beats: BeatInBar[], sec: number, bars: number): CountIn | null {
  if (beats.length < 2 || bars < 1) return null;
  let i = beats.findLastIndex((b) => b.at === 0 && b.t <= sec + ON_IT_S), early = 0;
  if (i < 0) { i = 0; early = Math.max(0, Math.floor((beats[0].t - sec + ON_IT_S) / (beats[1].t - beats[0].t))); }
  const b = beats[i], step = (beats[i + 1] ?? b).t - b.t || b.t - beats[i - 1].t, count = b.unit === 8 && b.beats % 3 === 0 ? b.beats / 3 : b.beats, n = bars * count, at = b.at - early;
  return { from: b.t - early * step, lengthS: n * step, clicks: Array.from({ length: n + 1 }, (_, k) => ({ before: (n - k) * step, first: (((at - (n - k)) % count) + count) % count === 0 })) };
}
