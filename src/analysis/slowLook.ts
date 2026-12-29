import { STATES } from './chordSpace.ts';
import { splitState } from './decode.ts';
import { triadOf } from './extensions.ts';
import { TONES } from './slash.ts';

/** One reading of a song: log scores of every chord and every bass note, frame by frame, and the path chosen through them. */
export interface Look { scores: Float32Array; basses: Float32Array; path: Int32Array }

const NONE = 0, RELATED_FROM = 2, WIDTH = STATES.length;
const notesOf = (chord: number): number[] => { const { root, quality } = STATES[chord]!; return [0, ...TONES[quality]].map((n) => (root + n) % 12); };
const sameTriad = (a: number, b: number): boolean => STATES[a]!.root === STATES[b]!.root && triadOf(STATES[a]!.quality) === triadOf(STATES[b]!.quality);
const related = (a: number, b: number): boolean => { const n = notesOf(b); return notesOf(a).filter((x) => n.includes(x)).length >= 2; };

/** The state that fills most of a stretch. */
function mostOf(path: Int32Array, from: number, to: number): number {
  const n = new Map<number, number>();
  for (let f = from; f < to; f++) n.set(path[f], (n.get(path[f]) ?? 0) + 1);
  return [...n].reduce((a, b) => (b[1] > a[1] ? b : a), [NONE, 0])[0];
}

/** How well a triad over its bass fits a stretch, by the best chord built on it. */
function fit({ scores, basses }: Look, state: number, [from, to]: [number, number]): number {
  const { chord, bass } = splitState(state), kinds = STATES.flatMap((s, c) => (s && sameTriad(c, chord) ? [c] : []));
  let sum = 0;
  for (let f = from; f < to; f++) sum += Math.max(...kinds.map((c) => scores[f * WIDTH + c])) + basses[f * 12 + bass];
  return sum / (to - from);
}

/**
 * The model misses chords of a single beat in fast songs. Played to it at half speed it hears them, but there it also takes
 * every step of a walking bass for a new chord. So, beat by beat, this says where the slow look is to be trusted:
 * - where it hears another harmony, one that does not share two notes with the chord of the first look;
 * - where it hears a related chord (D for Bm7) for two beats or more, and is surer of it than the first look of its own.
 * Another bass or name for the same triad is never taken from it.
 */
export function trustSlow(spans: [from: number, to: number][], first: Look, slow: Look): boolean[] {
  const one = spans.map(([a, z]) => mostOf(first.path, a, z)), two = spans.map(([a, z]) => mostOf(slow.path, a, z)), out = spans.map(() => false);
  const chord = (state: number): number => splitState(state).chord, key = (state: number): string => { const { chord: c, bass } = splitState(state); return c ? `${STATES[c]!.root} ${STATES[c]!.quality} ${bass}` : ''; };
  for (let i = 0; i < spans.length; ) {
    let end = i + 1;
    while (end < spans.length && key(two[end]) === key(two[i])) end++;
    const near: number[] = [];
    for (let b = i; b < end; b++) {
      if (one[b] === NONE || two[b] === NONE || one[b] === two[b]) continue;
      if (!related(chord(one[b]), chord(two[b]))) out[b] = true; else if (!sameTriad(chord(one[b]), chord(two[b]))) near.push(b);
    }
    if (near.length >= RELATED_FROM) {
      const surer = (l: Look, own: number[], other: number[]): number => near.reduce((s, b) => s + fit(l, own[b], spans[b]) - fit(l, other[b], spans[b]), 0);
      if (surer(slow, two, one) > surer(first, one, two)) for (const b of near) out[b] = true;
    }
    i = end;
  }
  return out;
}
