/** What was heard on one beat. */
export interface BeatEvidence {
  /** How much stronger than its neighbours the beat is, and how strongly a chord changes on it, about 0 to 1. */
  accent: number;
  change: number;
  /** Sound pattern of the beat, for finding repeats. Unit length. */
  pattern: Float32Array;
}
export interface BeatPlace { count: number; at: number }

const COUNTS = [2, 3, 4, 5, 7];
/**
 * How much each sign of a bar counts, and what it costs to change count, or to cut a bar short. Fitted on eight synthetic
 * metres, three with changes, and one live recording. Four searches from
 * different starting points agreed. Chord changes tell the most.
 */
export const WEIGHTS = { change: 5.46, accent: 1.15, first: 0.9, other: 0.06, repeat: 1.54, twice: 0.79, newCount: 3.52, slip: 4.85, three: 2.88, odd: 0.56 };

const similar = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * Finds how many beats make a bar, and where bars begin. Follows count and place together from beat to beat; bars end where
 * their count says, change count at a cost, and may be cut short once at a cost. `counts` limits the choice.
 * Returns the place of every beat and how clearly the last count beat the others.
 */
export function followBars(beats: BeatEvidence[], counts: number[] = COUNTS, first?: BeatPlace, w = WEIGHTS): { places: BeatPlace[]; lead: number } {
  const states = counts.flatMap((count) => Array.from({ length: count }, (_, at) => ({ count, at }))), n = states.length;
  const rare = (count: number): number => (count >= 5 ? w.odd : count === 3 ? w.three : 0);
  if (!beats.length) return { places: [], lead: 0 };
  const same = (i: number, lag: number): number => (i >= lag ? similar(beats[i].pattern, beats[i - lag].pattern) : 0);
  const downs = beats.map((b) => w.change * b.change + w.accent * b.accent - w.first), typical = downs.reduce((a, v) => a + v, 0) / downs.length;
  // what a bar of each length would score by chance: without this, long bars win simply by having fewer first beats
  const chance = new Map(counts.map((c) => [c, (typical * (1 - w.other * (c - 1))) / c]));
  const score = (i: number): number[] => {
    const down = downs[i], sims = counts.map((c) => { const one = same(i, c); return i >= 2 * c ? Math.max(one, w.twice * same(i, 2 * c) + (1 - w.twice) * one) : one; }), mean = sims.reduce((a, v) => a + v, 0) / sims.length;
    return states.map((s) => (s.at === 0 ? down : -w.other * down) - chance.get(s.count)! + (i >= Math.max(...counts) ? w.repeat * (sims[counts.indexOf(s.count)] - mean) : 0));
  };
  let delta = score(0).map((v, k) => (first ? (states[k].count === first.count && states[k].at === first.at ? 0 : -1e9) : v - rare(states[k].count)));
  const back: Int32Array[] = [new Int32Array(n)];
  for (let i = 1; i < beats.length; i++) {
    const here = score(i), next = new Array<number>(n), from = new Int32Array(n), top = delta.indexOf(Math.max(...delta));
    let end = -1;                                              // best bar that is complete
    for (let k = 0; k < n; k++) if (states[k].at === states[k].count - 1 && (end < 0 || delta[k] > delta[end])) end = k;
    for (let k = 0; k < n; k++) {
      const s = states[k];
      if (s.at > 0) { next[k] = delta[k - 1] + here[k]; from[k] = k - 1; continue; }
      const last = k + s.count - 1;
      const options: [number, number][] = [[delta[last], last], [delta[end] - w.newCount - rare(s.count), end], [delta[top] - w.slip - (states[top].count === s.count ? 0 : w.newCount + rare(s.count)), top]];
      const [v, f] = options.reduce((a, b) => (b[0] > a[0] ? b : a));
      next[k] = v + here[k]; from[k] = f;
    }
    delta = next; back.push(from);
  }
  let k = delta.indexOf(Math.max(...delta));
  const winner = states[k].count, best = delta[k], other = Math.max(...delta.filter((_, i) => states[i].count !== winner));
  const places: BeatPlace[] = new Array(beats.length);
  for (let i = beats.length - 1; i >= 0; i--) { places[i] = { ...states[k] }; k = back[i][k]; }
  return { places, lead: Number.isFinite(other) ? best - other : 99 };
}
