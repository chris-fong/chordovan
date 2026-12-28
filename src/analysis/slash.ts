import type { ChordLabel, Quality } from './types.ts';

// Tuned in Task 17 on the tuning excerpts only
export const SLASH = { minSeconds: 0.4, usual: { share: 0.5, lead: 0.2 }, unusual: { share: 0.65, lead: 0.35 } };

/** Notes of each chord above its root. */
export const TONES: Record<Quality, number[]> = {
  maj: [4, 7], min: [3, 7], '7': [4, 7, 10], maj7: [4, 7, 11], m7: [3, 7, 10], sus2: [2, 7], sus4: [5, 7], add9: [2, 4, 7], '6': [4, 7, 9], dim: [3, 6], aug: [4, 8], m7b5: [3, 6, 10],
  '9': [2, 4, 7, 10], maj9: [2, 4, 7, 11], m9: [2, 3, 7, 10], '11': [2, 4, 5, 7, 10], '13': [2, 4, 7, 9, 10], '7b9': [1, 4, 7, 10], '7#9': [3, 4, 7, 10], '7b5': [4, 6, 10], '7#5': [4, 8, 10], dim7: [3, 6, 9], '7sus4': [5, 7, 10],
};
const top = (a: ArrayLike<number>, from: number): number => { let b = from; for (let i = from; i < a.length; i++) if (a[i] > a[b]) b = i; return b - from; };

/** The bass to show: the root unless both readers clearly hear the same other note. `model` is none then C to B; `dsp` is C to B. */
export function decideBass(root: number, quality: Quality, model: Float32Array, dsp: Float32Array, durSec: number): number {
  const bass = top(model, 1);
  if (bass === root || bass !== top(dsp, 0) || dsp[bass] <= 0 || durSec < SLASH.minSeconds) return root;
  const step = (bass - root + 12) % 12, need = TONES[quality].includes(step) || step === 2 || step === 10 ? SLASH.usual : SLASH.unusual;
  const share = (model[bass + 1] + dsp[bass]) / 2, rootShare = (model[root + 1] + dsp[root]) / 2;
  return share >= need.share && share - rootShare >= need.lead ? bass : root;
}

const SAME_NOTES: Partial<Record<Quality, Record<number, Quality>>> = {
  m7: { 3: '6' }, '6': { 9: 'm7' }, sus2: { 7: 'sus4' }, sus4: { 5: 'sus2' }, aug: { 4: 'aug', 8: 'aug' }, dim7: { 3: 'dim7', 6: 'dim7', 9: 'dim7' },
};
/** Where the same notes have a name with the bass as root, uses that name: Am7 over C is C6. */
export function renameByBass(c: ChordLabel): ChordLabel {
  const quality = SAME_NOTES[c.quality]?.[(c.bass - c.root + 12) % 12];
  return quality ? { root: c.bass, quality, bass: c.bass } : c;
}
