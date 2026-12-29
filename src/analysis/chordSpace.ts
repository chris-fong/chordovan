import type { ModelFrames } from '../model/models.ts';
import type { Quality } from './types.ts';

const TRIADS = ['maj', 'min', 'sus4', 'sus2', 'dim', 'aug'] as const;
interface Recipe { triad: (typeof TRIADS)[number]; seventh?: number; ninth?: number; eleventh?: number; thirteenth?: number }
const MAJ7 = 1, FLAT7 = 2, DOUBLE_FLAT7 = 3, NINTH = 1, SHARP9 = 2, FLAT9 = 3, ADDED = 1;

/** Chord types that are only told apart once the whole chord has been heard: see extensions.ts and refineFlatFive. */
type Later = '7b5' | 'm6' | 'm11' | 'madd9' | 'mmaj7' | '69' | '9sus4' | 'maj7#5' | 'maj7#11' | '7#11' | '7b13' | 'm7sus4';
/** Which model outputs make up each chord type. Parts not named must be absent. */
export const RECIPES: Record<Exclude<Quality, Later>, Recipe> = {
  maj: { triad: 'maj' }, min: { triad: 'min' }, sus2: { triad: 'sus2' }, sus4: { triad: 'sus4' }, dim: { triad: 'dim' }, aug: { triad: 'aug' },
  '7': { triad: 'maj', seventh: FLAT7 }, m7: { triad: 'min', seventh: FLAT7 }, maj7: { triad: 'maj', seventh: MAJ7 },
  '6': { triad: 'maj', thirteenth: ADDED }, add9: { triad: 'maj', ninth: NINTH },
  m7b5: { triad: 'dim', seventh: FLAT7 }, dim7: { triad: 'dim', seventh: DOUBLE_FLAT7 },
  '7sus4': { triad: 'sus4', seventh: FLAT7 }, '7#5': { triad: 'aug', seventh: FLAT7 },
  '9': { triad: 'maj', seventh: FLAT7, ninth: NINTH }, maj9: { triad: 'maj', seventh: MAJ7, ninth: NINTH }, m9: { triad: 'min', seventh: FLAT7, ninth: NINTH },
  '7b9': { triad: 'maj', seventh: FLAT7, ninth: FLAT9 }, '7#9': { triad: 'maj', seventh: FLAT7, ninth: SHARP9 },
  '11': { triad: 'maj', seventh: FLAT7, ninth: NINTH, eleventh: ADDED },
  '13': { triad: 'maj', seventh: FLAT7, ninth: NINTH, thirteenth: ADDED },
};
const QUALITIES = Object.keys(RECIPES) as Exclude<Quality, Later>[];

export interface ChordState { root: number; quality: Quality }
/** No chord, then every type on every root. */
export const STATES: (ChordState | null)[] = [null, ...QUALITIES.flatMap((quality) => Array.from({ length: 12 }, (_, root) => ({ root, quality })))];

const log = (p: number): number => Math.log(p + 1e-6);

/** Log score of every state in every frame. */
export function scoreFrames(m: ModelFrames): Float32Array {
  const out = new Float32Array(m.frames * STATES.length);
  for (let f = 0; f < m.frames; f++) {
    const at = f * STATES.length, seventh = f * 4, ninth = f * 4, eleventh = f * 3, thirteenth = f * 3;
    out[at] = log(m.triad[f * 73]);
    QUALITIES.forEach((quality, q) => {
      const r = RECIPES[quality], open11 = quality === '13';             // a 13th is played with or without the 11th
      const extra = log(m.seventh[seventh + (r.seventh ?? 0)]) + log(m.ninth[ninth + (r.ninth ?? 0)]) + log(m.thirteenth[thirteenth + (r.thirteenth ?? 0)])
        + (open11 ? log(Math.max(m.eleventh[eleventh], m.eleventh[eleventh + ADDED])) : log(m.eleventh[eleventh + (r.eleventh ?? 0)]));
      const base = f * 73 + 1 + TRIADS.indexOf(r.triad) * 12;
      for (let root = 0; root < 12; root++) out[at + 1 + q * 12 + root] = log(m.triad[base + root]) + extra;
    });
  }
  return out;
}

export const FLAT_FIVE_RATIO = 1.5;
/** The model has no flat five on a dominant 7th, so compare the two fifths directly. */
export function refineFlatFive(q: Quality, root: number, chromaLin: Float32Array): Quality {
  return q === '7' && chromaLin[(root + 6) % 12] >= FLAT_FIVE_RATIO * chromaLin[(root + 7) % 12] ? '7b5' : q;
}
