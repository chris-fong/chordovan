import { HEADS, type ModelFrames } from '../model/models.ts';
import { RECIPES } from './chordSpace.ts';
import type { Quality } from './types.ts';

export type Triad = 'maj' | 'min' | 'sus4' | 'sus2' | 'dim' | 'aug';
export const triadOf = (q: Quality): Triad => (q in RECIPES ? RECIPES[q as keyof typeof RECIPES].triad : 'maj');
/** What the model heard above the triad, added up as logs, and how strong each pitch was. */
export interface Heard { seventh: Float64Array; ninth: Float64Array; eleventh: Float64Array; thirteenth: Float64Array; chroma: Float64Array; frames: number }
const PARTS = ['seventh', 'ninth', 'eleventh', 'thirteenth'] as const;
export const nothing = (): Heard => ({ ...(Object.fromEntries(PARTS.map((p) => [p, new Float64Array(HEADS[p])])) as Pick<Heard, (typeof PARTS)[number]>), chroma: new Float64Array(12), frames: 0 });
/** Adds one frame of the model's output. */
export function hear(h: Heard, m: ModelFrames, f: number, weight = 1): void {
  for (const p of PARTS) for (let k = 0, w = HEADS[p]; k < w; k++) h[p][k] += weight * Math.log(m[p][f * w + k] + 1e-4);
  h.frames += weight;
}

/**
 * The model is shy of 7ths: on "Kau 1, 2, 3..." it finds one in three. How loud the 7th itself is says as much as the model
 * does, and on minor chords 7ths are common. Fitted on half of that song and tried on the other: 79% found, 2% false. The
 * rest is claimed only where the model is close to sure: with a looser limit, plain minor chords turned into m11.
 */
const FLAT7 = { odds: 1.1, loud: 1.9, minor: 1, need: 1 }, NEED = { maj7: -2, ninth: -1.3, eleventh: -1.5, thirteenth: -1, alone: -0.7, altered: -0.5 };

/** The full name of a chord whose triad is known. */
export function extend(triad: Triad, root: number, h: Heard): Quality {
  if (!h.frames) return triad;
  const odds = (p: (typeof PARTS)[number], k: number): number => (h[p][k] - h[p][0]) / h.frames, top = Math.max(...h.chroma), loud = (step: number): number => (top > 0 ? h.chroma[(root + step) % 12] / top : 0);
  const small = triad === 'min' || triad === 'dim', flat = odds('seventh', 2), major = odds('seventh', 1);
  const flat7 = FLAT7.odds * flat + FLAT7.loud * loud(10) + (small ? FLAT7.minor : 0) > FLAT7.need && flat >= major - 1, maj7 = !flat7 && major > NEED.maj7 && major > flat, seventh = flat7 || maj7;
  const nine = odds('ninth', 1) > (seventh ? NEED.ninth : NEED.alone), sharp9 = odds('ninth', 2) > NEED.altered, flat9 = odds('ninth', 3) > NEED.altered;
  const eleven = odds('eleventh', 1) > NEED.eleventh, sharp11 = odds('eleventh', 2) > NEED.altered, thirteen = odds('thirteenth', 1) > (seventh ? NEED.thirteenth : NEED.alone), flat13 = odds('thirteenth', 2) > NEED.altered;
  if (triad === 'dim') return odds('seventh', 3) > Math.max(NEED.altered, flat) ? 'dim7' : flat7 ? 'm7b5' : 'dim';
  if (triad === 'aug') return flat7 ? '7#5' : maj7 ? 'maj7#5' : 'aug';
  if (triad === 'sus2') return 'sus2';
  if (triad === 'sus4') return flat7 ? (nine ? '9sus4' : '7sus4') : 'sus4';
  if (triad === 'min') return flat7 ? (eleven ? 'm11' : nine ? 'm9' : 'm7') : maj7 && major > NEED.alone ? 'mmaj7' : thirteen ? 'm6' : nine ? 'madd9' : 'min';
  if (flat7) return flat9 ? '7b9' : sharp9 ? '7#9' : sharp11 ? '7#11' : flat13 ? '7b13' : thirteen ? '13' : eleven ? '11' : nine ? '9' : '7';
  if (maj7) return sharp11 ? 'maj7#11' : nine ? 'maj9' : 'maj7';
  return thirteen ? (nine ? '69' : '6') : nine ? 'add9' : 'maj';
}
