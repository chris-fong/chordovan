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
 * How much each sign of a bar counts, and what it costs to change count (`newCount`), or to cut a bar short (`slip`).
 * Songs hold their bars far more firmly than any few bars of evidence do: chords that come a beat early for eight bars, or
 * half a verse that repeats every five beats, must not move beat 1. So a change has to earn its cost twice, going and
 * coming back. On two live recordings the best false change earns 20, and the real one, four bars of 7/4, earns 31.
 */
export const WEIGHTS = { change: 4.44, accent: 3.27, first: 2.63, other: 0.11, repeat: 8, twice: 0.7, newCount: 12, slip: 20, three: 8.71, odd: 2.55, away: 3, compound: 0.17, restart: 3 };

const similar = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * Finds how many beats make a bar, and where bars begin. Follows count and place together from beat to beat; bars end where
 * their count says, change count at a cost, and may be cut short once at a cost. `counts` limits the choice; `home` is the count
 * most of the song is in, which is easy to return to and hard to leave. `restarts` are beats where the count may begin anew
 * at little cost, because the tempo changes there.
 * Returns the place of every beat, how clearly the last count beat the others, and how much better first beats and repeats
 * fit than chance over the last beats: near 0 when nothing marks the bars.
 */
export function followBars(beats: BeatEvidence[], counts: number[] = COUNTS, home?: number, w = WEIGHTS, restarts?: ReadonlySet<number>): { places: BeatPlace[]; lead: number; supports: number[] } {
  const states = counts.flatMap((count) => Array.from({ length: count }, (_, at) => ({ count, at }))), n = states.length;
  const rare = (count: number): number => (count === home ? 0 : (home ? w.away : 0) + (count >= 5 ? w.odd : count === 3 ? w.three : 0));
  // beats of three sound alike whatever the bar, so repeats say less there
  const strength = w.repeat * (counts.includes(2) ? w.compound : 1);
  if (!beats.length) return { places: [], lead: 0, supports: [] };
  const alike = (i: number, lag: number): number => similar(beats[i].pattern, beats[i - lag].pattern);
  // Beats close together always resemble each other more, so a repeat counts only by how far it stands out from its neighbours
  const repeats = new Map([...new Set(counts.flatMap((c) => [c, 2 * c]))].map((lag) => [lag, Float64Array.from(beats, (_, i) => (i > lag ? alike(i, lag) - (alike(i, lag - 1) + alike(i, lag + 1)) / 2 : 0))]));
  const same = (i: number, lag: number): number => repeats.get(lag)![i];
  const downs = beats.map((b) => w.change * b.change + w.accent * b.accent - w.first), typical = downs.reduce((a, v) => a + v, 0) / downs.length;
  // what a bar of each length would score by chance: without this, long bars win simply by having fewer first beats
  const chance = new Map(counts.map((c) => [c, (typical * (1 - w.other * (c - 1))) / c]));
  // the first bar of a new count is like the bars after it, the last like those before: the side that fits better counts
  const fit = (one: number, two: number | undefined): number => (two === undefined ? one : Math.max(one, w.twice * two + (1 - w.twice) * one));
  const before = (i: number, c: number): number => fit(same(i, c), i > 2 * c ? same(i, 2 * c) : undefined);
  const after = (i: number, c: number): number => (i + c >= beats.length ? -Infinity : fit(same(i + c, c), i + 2 * c < beats.length ? same(i + 2 * c, 2 * c) : undefined));
  const score = (i: number): number[] => {
    const down = downs[i], sims = counts.map((c) => Math.max(before(i, c), after(i, c))), mean = sims.reduce((a, v) => a + v, 0) / sims.length;
    return states.map((s) => (s.at === 0 ? down : -w.other * down) - chance.get(s.count)! + (i > Math.max(...counts) ? strength * (sims[counts.indexOf(s.count)] - mean) : 0));
  };
  let delta = score(0).map((v, k) => v - rare(states[k].count));
  const back: Int32Array[] = [new Int32Array(n)];
  for (let i = 1; i < beats.length; i++) {
    const here = score(i), next = new Array<number>(n), from = new Int32Array(n), top = delta.indexOf(Math.max(...delta)), slip = restarts?.has(i) ? w.restart : w.slip;
    let end = -1;                                              // best bar that is complete
    for (let k = 0; k < n; k++) if (states[k].at === states[k].count - 1 && (end < 0 || delta[k] > delta[end])) end = k;
    for (let k = 0; k < n; k++) {
      const s = states[k];
      if (s.at > 0) { next[k] = delta[k - 1] + here[k]; from[k] = k - 1; continue; }
      const last = k + s.count - 1;
      const options: [number, number][] = [[delta[last], last], [delta[end] - w.newCount - rare(s.count), end], [delta[top] - slip - (states[top].count === s.count ? 0 : w.newCount + rare(s.count)), top]];
      const [v, f] = options.reduce((a, b) => (b[0] > a[0] ? b : a));
      next[k] = v + here[k]; from[k] = f;
    }
    delta = next; back.push(from);
  }
  let k = delta.indexOf(Math.max(...delta));
  const winner = states[k].count, best = delta[k], other = Math.max(...delta.filter((_, i) => states[i].count !== winner));
  const places: BeatPlace[] = new Array(beats.length);
  for (let i = beats.length - 1; i >= 0; i--) { places[i] = { ...states[k] }; k = back[i][k]; }
  // how well the bars fit around each beat
  const supports = beats.map((_, k) => {
    let on = 0, off = 0, ons = 0, repeats = 0;
    const from = Math.max(0, Math.min(k - 8, beats.length - 16)), to = Math.min(beats.length, from + 16);
    for (let i = from; i < to; i++) {
      const mark = beats[i].change + beats[i].accent, down = places[i].at === 0;
      if (down) { on += mark; ons++; } else off += mark;
      repeats += same(i, places[i].count);
    }
    return (ons ? on / ons : 0) - (to - from > ons ? off / (to - from - ons) : 0) + repeats / (to - from);
  });
  return { places, lead: Number.isFinite(other) ? best - other : 99, supports };
}
