import type { ChordLabel, Quality } from './types.ts';

/** Notes of each chord above its root. */
export const TONES: Record<Quality, number[]> = {
  maj: [4, 7], min: [3, 7], '7': [4, 7, 10], maj7: [4, 7, 11], m7: [3, 7, 10], sus2: [2, 7], sus4: [5, 7], add9: [2, 4, 7], '6': [4, 7, 9], dim: [3, 6], aug: [4, 8], m7b5: [3, 6, 10],
  '9': [2, 4, 7, 10], maj9: [2, 4, 7, 11], m9: [2, 3, 7, 10], '11': [2, 4, 5, 7, 10], '13': [2, 4, 7, 9, 10], '7b9': [1, 4, 7, 10], '7#9': [3, 4, 7, 10], '7b5': [4, 6, 10], '7#5': [4, 8, 10], dim7: [3, 6, 9], '7sus4': [5, 7, 10],
  m6: [3, 7, 9], m11: [2, 3, 5, 7, 10], madd9: [2, 3, 7], mmaj7: [3, 7, 11], '69': [2, 4, 7, 9], '9sus4': [2, 5, 7, 10], 'maj7#5': [4, 8, 11], 'maj7#11': [4, 6, 7, 11], '7#11': [4, 6, 7, 10], '7b13': [4, 7, 8, 10], m7sus4: [5, 7, 10],
};
const SAME_NOTES: Partial<Record<Quality, Record<number, Quality>>> = {
  m7: { 3: '6' }, '6': { 9: 'm7' }, sus2: { 7: 'sus4' }, sus4: { 5: 'sus2' }, aug: { 4: 'aug', 8: 'aug' }, dim7: { 3: 'dim7', 6: 'dim7', 9: 'dim7' },
};
/** Where the same notes have a name with the bass as root, uses that name: Am7 over C is C6. */
export function renameByBass(c: ChordLabel): ChordLabel {
  const quality = SAME_NOTES[c.quality]?.[(c.bass - c.root + 12) % 12];
  return quality ? { root: c.bass, quality, bass: c.bass } : c;
}
