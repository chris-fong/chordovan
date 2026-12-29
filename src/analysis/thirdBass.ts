import type { Twin } from './repeats.ts';

/**
 * What the model hears of the third against the root, as the log of their ratio, and how many dB louder the third is in the
 * sound itself, put together. Weights and limit are from four songs with sheets. A rule fitted without "Pilihanku" found all
 * 18 of its beats with the third in the bass and invented none; the model alone found 10 and invented 4.
 */
const PER_DB = 0.2, LIMIT = -0.72;
/** From this many beats on, the last beat does not count: there the bass is often on its way to the next chord. */
const WALKS_FROM = 2;
/** How many beats a bass note has to stay to be written on its own. */
const STAYS = 2;
/** Two notes this far apart leave no doubt which is the bass, or little doubt. */
const CLEAR_DB = 8, THERE_DB = 5;
/** The second in a climbing bass: 7.3 to 13 dB above the root in "Kau 1, 2, 3...", and at most 5.4 where the bass only walks through. */
const CLIMBS_DB = 6.5;

export interface HeardBass { /** 13 a frame: none, then C to B. */ bass: Float32Array; /** The beats as frames. */ spans: [from: number, to: number][]; twins: Twin[][]; /** By how many dB one pitch class is louder in the bass than another, between two frames. */ louder(a: number, b: number, from: number, to: number): number }

/**
 * Whether a major chord stands on its third, as E/G sharp does. The model prefers the root as bass, most of all under a loud
 * kick drum, but over a chord that really stands on its root it hears next to nothing of the third. So the third need not
 * win: being clearly heard is enough. A model's hint is weak and a bass player walks, so neither the hint nor what is measured
 * decides alone. Every beat of the chord, and of its other rounds in the song, has the same say.
 */
export function thirdInBass(root: number, from: number, to: number, heard: HeardBass): boolean {
  const beats = beatsOf(from, to, heard);
  if (beats.length >= WALKS_FROM) beats.pop();
  const parts: [span: [number, number], weight: number][] = beats.flatMap((i): [[number, number], number][] => [[heard.spans[i], 1], ...heard.twins[i].map((t): [[number, number], number] => [heard.spans[t.beat], t.weight])]);
  return leans((root + 4) % 12, root, parts.length ? parts : [[[from, to], 1]], heard) > 0;
}

/**
 * Where the bass steps down from the root of a long major chord to its minor seventh and stays there until the chord ends,
 * as in E, E/D, C sharp minor: the first frame of that part, or null. Both parts last at least two beats. The measured
 * level is taken over the whole part, which is steadier than beat by beat.
 */
export const stepsDown = (root: number, from: number, to: number, heard: HeardBass): number | null => movesTo((root + 10) % 12, STAYS, root, from, to, heard);

/**
 * Where the bass goes from the root to the third on its way to the chord a half step above that third, as in B7, B7/D sharp,
 * Em. Only to be asked where such a chord follows: elsewhere it also finds basses that merely walk by. One beat on the root
 * is enough before it.
 */
export const leadsUp = (root: number, from: number, to: number, heard: HeardBass): number | null => movesTo((root + 4) % 12, 1, root, from, to, heard);

/**
 * A bass that climbs through a chord of three beats, one note a beat: E, F sharp, G sharp. Then every beat stands for itself.
 * `second` is where the bass is on the second and `last` where it reaches the third, as frames. The last beat is a chord over
 * its third only if that is beyond doubt and the model hears it too (`third`). A chord that was held before keeps its name:
 * there the bass only walks on.
 */
export function climbs(root: number, from: number, to: number, heard: HeardBass): { second: number; last: number; third: boolean } | null {
  const beats = beatsOf(from, to, heard).map((i) => heard.spans[i]), third = (root + 4) % 12;
  if (beats.length !== 3) return null;
  const [, second, last] = beats, top = heard.louder(third, root, ...last);
  if (heard.louder((root + 2) % 12, root, ...second) <= CLIMBS_DB || top <= THERE_DB) return null;
  return { second: second[0], last: last[0], third: top > CLEAR_DB && leans(third, root, [[last, 1]], heard) > 0 };
}

function movesTo(note: number, head: number, root: number, from: number, to: number, heard: HeardBass): number | null {
  const beats = beatsOf(from, to, heard), at = (i: number): number => heard.spans[beats[i]][0];
  let best = 0, found: number | null = null;
  for (let k = head; k <= beats.length - STAYS; k++) {
    const above = -leans(note, root, [[[from, at(k)], 1]], heard), below = leans(note, root, [[[at(k), to], 1]], heard), sum = above * Math.min(k, 4) + below * Math.min(beats.length - k, 4);
    if (above > 0 && below > 0 && sum > best) { best = sum; found = at(k); }
  }
  return found;
}

const beatsOf = (from: number, to: number, { spans }: HeardBass): number[] => spans.flatMap(([a, z], i) => (Math.min(to, z) - Math.max(from, a) > (z - a) / 2 ? [i] : []));

/** Above 0 where a note, and not the root, is the bass of these stretches. */
function leans(note: number, root: number, parts: [span: [number, number], weight: number][], { bass, louder }: HeardBass): number {
  let onNote = 1e-3, onRoot = 1e-3, db = 0, all = 0;
  for (const [[a, z], weight] of parts) {
    for (let f = a; f < z; f++) { onNote += (weight * bass[f * 13 + 1 + note]) / (z - a); onRoot += (weight * bass[f * 13 + 1 + root]) / (z - a); }
    db += weight * louder(note, root, a, z); all += weight;
  }
  return Math.log(onNote / onRoot) + (PER_DB * db) / all - LIMIT;
}
