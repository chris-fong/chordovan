const SLOWEST = 48, FASTEST = 235;
// The poll: each stretch of the song votes for the tempos at which it repeats itself
const POLL_S = 8, POLL_EVERY_S = 4, POLL_STEP = 1.012, POLL_BEATS = 4, CLEAR = 0.08;
// The lock: what a beat gains, and what it costs to drift, to change tempo, or to use a tempo with few votes
const ZONE = 3, REST = 13, MISSED = -3, DRIFT = 60, DRIFT_MAX = 0.08, CHANGE = 40, UNVOTED = 1.2, USUAL_BPM = 115, USUAL_SPREAD = 0.8, PRIOR = 0.35;
const LOCAL_S = 4, STANDS_OUT = 1.6, FEW = 6, BRIDGE_S = 30, SAME_TEMPO = 0.03, SAME = 0.04;
// Sections: how far one beat may stray, and how much better two tempos must fit than one
const STRAY = 0.03, STRAY_MAX = 3, SPLIT = 14, SHORT = 16;

export interface Vote { bpm: number; share: number }
export interface TempoSection { from: number; to: number; bpm: number }

/** Asks every stretch of the song for its tempos and adds up the answers. The favourite has share 1. */
export function pollTempo(strength: Float32Array, rate: number): Vote[] {
  const votes: Vote[] = [];
  for (let bpm = SLOWEST; bpm <= FASTEST; bpm *= POLL_STEP) votes.push({ bpm, share: 0 });
  const size = Math.min(strength.length, Math.round(POLL_S * rate)), hop = Math.round(POLL_EVERY_S * rate), longest = Math.min(size - 1, Math.ceil((60 * rate * POLL_BEATS) / SLOWEST) + 1);
  if (size < 2 * rate) return votes;
  for (let at = 0; at + size <= strength.length; at += hop) {
    let mean = 0;
    for (let i = 0; i < size; i++) mean += strength[at + i] / size;
    const like = new Float64Array(longest + 1);
    for (let lag = 0; lag <= longest; lag++) { let sum = 0; for (let i = lag; i < size; i++) sum += (strength[at + i] - mean) * (strength[at + i - lag] - mean); like[lag] = sum / (size - lag); }
    if (like[0] <= 0) continue;
    const scores = votes.map(({ bpm }) => {
      const period = (60 * rate) / bpm;
      let sum = 0, n = 0;
      for (let k = 1; k <= POLL_BEATS && k * period < longest; k++, n++) { const lag = Math.floor(k * period), part = k * period - lag; sum += like[lag] * (1 - part) + like[lag + 1] * part; }
      return n ? sum / n / like[0] : 0;
    });
    const top = Math.max(...scores);
    if (top >= CLEAR) scores.forEach((s, i) => { votes[i].share += top * Math.max(0, s / top) ** 3; });
  }
  const most = Math.max(...votes.map((v) => v.share));
  if (most > 0) for (const v of votes) v.share /= most;
  return votes;
}

const NONE = 255, POLL_AGAIN = 1.25, POLL_AGAIN_S = 4;

/**
 * Finds the beats of everything heard so far, as frame numbers. One tempo is kept for as long as it fits; a quiet stretch or a
 * few odd bars cost less than changing, and only a stretch that keeps fitting another tempo better is a tempo change.
 * The poll is taken again as the song grows, and the whole song is then read again with the new votes.
 */
export class TempoLock {
  readonly #rate: number;
  readonly #periods: number[] = [];
  readonly #keep: number;
  #strength: Float32Array;
  #hit: Float32Array;
  #total: Float32Array;                          // best score of a beat on each frame, reached at each tempo
  #from: Uint8Array;                             // and the tempo of the beat before it
  #top: Float32Array;
  #topAt: Uint8Array;
  #prior: number[] = [];
  #n = 0;
  #read = 0;                                     // frames scored so far
  #polledAt = 0;
  #dropped = 0;
  #tried = new Map<number, { bpm: number; lead: number; beats: number }>();     // by where each stretch starts
  /** The stretches of one tempo in the beats last returned. `first` is the number of the first beat. */
  tempos: { first: number; bpm: number; lead: number }[] = [];

  /** `keepS` is how much of the song is remembered. */
  constructor(rate: number, keepS = 600) {
    this.#rate = rate; this.#keep = Math.round(keepS * rate);
    for (let p = Math.round((60 * rate) / FASTEST); p <= Math.round((60 * rate) / SLOWEST); p++) this.#periods.push(p);
    this.#strength = this.#hit = this.#total = this.#top = new Float32Array(0); this.#from = this.#topAt = new Uint8Array(0);
  }

  /** Frames thrown away because the history is full. Frame numbers count from the very start all the same. */
  get dropped(): number { return this.#dropped; }

  /** `strength` is how much each frame looks like a beat, 0 to 1. */
  push(strength: ArrayLike<number>): void {
    if (this.#n + strength.length > this.#keep) this.#drop(Math.min(this.#n, Math.max(strength.length, this.#keep >> 2)));
    if (this.#n + strength.length > this.#strength.length) this.#grow(Math.max(this.#n + strength.length, 2 * this.#strength.length, 30 * this.#rate));
    for (let i = 0; i < strength.length; i++) {
      this.#strength[this.#n] = strength[i]; this.#hit[this.#n++] = hitOf(strength[i]);
    }
  }

  beats(): number[] {
    const n = this.#n, rate = this.#rate, periods = this.#periods, k = periods.length;
    this.tempos = [];
    if (n < 2 * rate) return [];
    if (!this.#polledAt || (n >= this.#polledAt * POLL_AGAIN && n >= this.#polledAt + POLL_AGAIN_S * rate) || n >= this.#polledAt + 20 * rate) this.#poll();
    if (!this.#prior.length) return [];
    this.#score(n);
    let t = n - 1;
    for (let q = Math.max(0, n - periods[k - 1]); q < n; q++) if (this.#top[q] > this.#top[t]) t = q;
    const beats: number[] = [];
    for (let i = this.#topAt[t]; ;) { beats.push(t); const f = this.#from[t * k + i]; if (f === NONE) break; t -= periods[i]; i = f; }
    return this.#exact(bridge(beats.reverse(), this.#strength.subarray(0, n), rate)).map((b) => b + this.#dropped);
  }

  /** The tracker counts in whole frames and slides along in soft passages, so every stretch of one tempo is run again at its exact tempo. */
  #exact(beats: number[]): number[] {
    const sections = tempoSections(beats), strength = this.#strength.subarray(0, this.#n), out: number[] = [], tried = new Map<number, { bpm: number; lead: number; beats: number }>();
    this.tempos = [];
    if (!sections.length) return beats;
    const groups: { from: number; to: number; bpm: number; runs: number[][] }[] = [];
    for (const q of sections) {
      const run = beats.filter((b) => b >= q.from && b <= q.to), bpm = (fitTempo([run])?.bpm ?? q.bpm) * this.#rate, g = groups.at(-1);
      if (g && q.from - g.to < 1 && Math.abs(bpm / g.bpm - 1) <= SAME) { g.to = q.to; g.runs.push(run); g.bpm = (fitTempo(g.runs)?.bpm ?? g.bpm / this.#rate) * this.#rate; } else groups.push({ from: q.from, to: q.to, bpm, runs: [run] });
    }
    const gain = gains(this.#hit.subarray(0, this.#n)), found: { bpm: number; lead: number; beats: number[] }[] = [];
    for (const g of groups) {
      const size = g.runs.reduce((a, r) => a + r.length, 0), key = [...this.#tried.keys()].find((k) => Math.abs(k - g.from - this.#dropped) < 2 * this.#rate), known = key === undefined ? undefined : this.#tried.get(key)!;
      const first = Math.max(0, Math.round(g.from - (30 * this.#rate) / g.bpm)), last = Math.min(this.#n, Math.round(g.to + (30 * this.#rate) / g.bpm) + 1);
      if (size < FEW) { found.push({ bpm: g.bpm, lead: 0, beats: g.runs.flat() }); continue; }
      const again = !known || size >= known.beats + Math.max(4, known.beats * TRY_AGAIN) || size < known.beats || Math.abs(known.bpm / g.bpm - 1) > SAME;
      const run = again ? runTempo(strength, this.#rate, first, last, g.bpm, gain) : { bpm: known.bpm, lead: known.lead, beats: layGrid(gain, this.#rate, first, last, known.bpm).beats() };
      tried.set(g.from + this.#dropped, { bpm: run.bpm, lead: run.lead, beats: again ? size : known!.beats });
      found.push({ bpm: run.bpm, lead: run.lead, beats: run.beats });
    }
    // a few beats sliding from one tempo to the next are no tempo of their own
    for (let i = found.length - 2; i > 0; i--) if (found[i].beats.length < FEW && found[i - 1].beats.length >= FEW && found[i + 1].beats.length >= FEW && found[i + 1].beats[0] - found[i - 1].beats.at(-1)! <= WINDOW_S * this.#rate) found.splice(i, 1);
    for (let i = 1; i < found.length; i++) if (found[i - 1].beats.length >= FEW && found[i].beats.length >= FEW) [found[i - 1].beats, found[i].beats] = handOver(found[i - 1], found[i], gain, this.#rate);
    for (const f of found) {
      const end = out.at(-1) ?? -Infinity, beats = f.beats.filter((b) => b - end > (20 * this.#rate) / f.bpm);
      if (beats.length) { this.tempos.push({ first: out.length, bpm: f.bpm, lead: f.lead }); out.push(...beats); }
    }
    this.#tried = tried;
    return out;
  }

  /** Takes the poll and, if it moved, forgets the scores so that the whole song is read with the new votes. */
  #poll(): void {
    this.#polledAt = this.#n;
    const votes = pollTempo(this.#strength.subarray(0, this.#n), this.#rate);
    if (!votes.some((v) => v.share > 0)) { this.#prior = []; return; }
    this.#prior = this.#periods.map((p) => {
      const bpm = (60 * this.#rate) / p, i = Math.log(bpm / SLOWEST) / Math.log(POLL_STEP), share = Math.max(votes[Math.max(0, Math.floor(i))]?.share ?? 0, votes[Math.ceil(i)]?.share ?? 0);
      return -PRIOR * (Math.log2(bpm / USUAL_BPM) / USUAL_SPREAD) ** 2 - UNVOTED * (1 - share);
    });
    this.#read = 0;
  }

  #score(n: number): void {
    const k = this.#periods.length, total = this.#total, from = this.#from, top = this.#top, topAt = this.#topAt, hit = this.#hit;
    // the last few frames are scored again, because a beat is judged by the frames after it as well
    for (let t = Math.max(0, this.#read - ZONE); t < n; t++) {
      let g = 0, best = -Infinity, bestAt = 0;
      for (let z = 0; z < ZONE && t + z < n; z++) g += hit[t + z];
      g = Math.max(MISSED, g);
      for (let i = 0; i < k; i++) {
        const p = this.#periods[i], before = t - p;
        let v = 0, f = NONE;                                        // a first beat
        if (before >= 0) {
          if (top[before] - CHANGE > v) { v = top[before] - CHANGE; f = topAt[before]; }
          const reach = Math.max(1, Math.floor(p * DRIFT_MAX)), row = before * k;
          for (let j = Math.max(0, i - reach); j <= Math.min(k - 1, i + reach); j++) { const c = total[row + j] - (DRIFT * Math.abs(i - j)) / p; if (c > v) { v = c; f = j; } }
        }
        const s = v + g + this.#prior[i];
        total[t * k + i] = s; from[t * k + i] = f;
        if (s > best) { best = s; bestAt = i; }
      }
      top[t] = best; topAt[t] = bestAt;
    }
    this.#read = n;
  }

  #drop(frames: number): void {
    for (const a of [this.#strength, this.#hit]) a.copyWithin(0, frames, this.#n);
    this.#n -= frames; this.#dropped += frames; this.#read = 0; this.#polledAt = 0;
  }

  #grow(to: number): void {
    const size = Math.min(to, this.#keep), k = this.#periods.length, bigger = <T extends Float32Array | Uint8Array>(a: T, length: number): T => { const b = new (a.constructor as new (n: number) => T)(length); b.set(a); return b; };
    this.#strength = bigger(this.#strength, size); this.#hit = bigger(this.#hit, size); this.#top = bigger(this.#top, size); this.#topAt = bigger(this.#topAt, size);
    this.#total = bigger(this.#total, size * k); this.#from = bigger(this.#from, size * k);
  }
}

// Running one tempo: what it costs to move the count by a step of the clock, or anywhere at once. Stiff to choose the tempo,
// because a grid that bends fits any tempo; loose to place the beats, because people are not clocks
const STIFF = { nudge: 8, slip: 25 }, LOOSE = { nudge: 2.2, slip: 40 }, REACH = 3, TRY = 0.03, TRY_STEP = 0.25, ROUND = 1.5, TRY_AGAIN = 1 / 16, RIVAL_BPM = 0.75;

const hitOf = (strength: number): number => { const a = Math.min(0.98, Math.max(0.01, strength ** 1.5)); return Math.log(a) - Math.log((1 - a) / REST); };
/** How much each frame looks like a beat, over the frames right after it. */
function gains(hit: Float32Array): Float32Array {
  const out = new Float32Array(hit.length);
  for (let t = 0; t < hit.length; t++) { let g = 0; for (let z = 0; z < ZONE && t + z < hit.length; z++) g += hit[t + z]; out[t] = Math.max(MISSED, g); }
  return out;
}

/** Lays a grid of exactly this tempo over the frames and lets it follow the players. The better the tempo, the less it has to move. */
function layGrid(gain: Float32Array, rate: number, from: number, to: number, bpm: number, { nudge, slip } = LOOSE): { score: number; beats: () => number[] } {
  const period = (60 * rate) / bpm, width = Math.round(period), count = Math.floor((to - from) / period), back: Int16Array[] = [];
  const at = (k: number, d: number): number => { const t = Math.round(from + k * period + d); return t >= from && t < to && t < gain.length ? gain[t] : 0; };
  let score = Float32Array.from({ length: width }, (_, d) => at(0, d));
  for (let k = 1; k < count; k++) {
    const next = new Float32Array(width), prev = new Int16Array(width);
    let top = 0;
    for (let d = 1; d < width; d++) if (score[d] > score[top]) top = d;
    for (let d = 0; d < width; d++) {
      let v = score[top] - slip, f = top;
      for (let e = -REACH; e <= REACH; e++) { const o = d + e; if (o >= 0 && o < width && score[o] - nudge * Math.abs(e) > v) { v = score[o] - nudge * Math.abs(e); f = o; } }
      next[d] = v + at(k, d); prev[d] = f;
    }
    score = next; back.push(prev);
  }
  let end = 0;
  for (let d = 1; d < width; d++) if (score[d] > score[end]) end = d;
  return { score: count > 0 ? score[end] : -Infinity, beats: () => { const out: number[] = []; for (let k = count - 1, d = end; k >= 0; k--) { out.push(Math.round(from + k * period + d)); if (k) d = back[k - 1][d]; } return out.reverse(); } };
}

export interface Run { bpm: number; /** How much better it fits than any tempo that would read differently. */ lead: number; beats: number[] }

/** Runs tempos close to a guess over a stretch of the song and keeps the one that fits best. Whole numbers win a tie: most music is made to a click. */
export function runTempo(strength: Float32Array, rate: number, from: number, to: number, guess: number, gain = gains(strength.map(hitOf))): Run {
  const tried: { bpm: number; score: number }[] = [], usual = (to - from) / ((60 * rate) / guess);
  for (let bpm = Math.floor((guess * (1 - TRY)) / TRY_STEP) * TRY_STEP; bpm <= guess * (1 + TRY); bpm += TRY_STEP) {
    const count = Math.max(1, Math.floor(((to - from) * bpm) / (60 * rate)));
    tried.push({ bpm, score: (layGrid(gain, rate, from, to, bpm, STIFF).score * usual) / count + (Number.isInteger(bpm) ? ROUND : 0) });      // per beat, so that more beats are no advantage
  }
  const best = tried.reduce((a, t) => (t.score > a.score ? t : a)), others = tried.filter((t) => Math.abs(t.bpm - best.bpm) >= RIVAL_BPM).map((t) => t.score);
  return { bpm: best.bpm, lead: best.score - Math.max(...others), beats: layGrid(gain, rate, from, to, best.bpm).beats() };
}

const WINDOW_S = 8, SURE = 12, NEAREST = 0.6, TIE = 2, OFF_BEAT = 12;
/** The beats of a stretch, straightened near one end by those further in and counted on past it for a while. `way` is 1 for its end, -1 for its start. */
function extended(beats: number[], period: number, way: 1 | -1, until: number): number[] {
  const list = way === 1 ? beats : [...beats].reverse(), edge = Math.min(4, list.length >> 2), n = list.length, sure = list.slice(Math.max(0, n - edge - SURE), n - edge);
  const from = n - edge - sure.length, starts = sure.map((b, i) => b - way * (from + i) * period).sort((a, b) => a - b), start = starts[starts.length >> 1], out = list.slice(0, n - edge);
  for (let i = n - edge; way * (until - (start + way * i * period)) >= 0; i++) out.push(Math.round(start + way * i * period));
  return way === 1 ? out : out.reverse();
}

/**
 * Finds the moment one tempo gives way to the next. Around the change the old one is run on past it and the new one run back
 * before it, and the change goes where both together fit what was played best. The old tempo is counted through a silence, so
 * the new one starts on its first beat that is heard.
 */
function handOver(a: { bpm: number; beats: number[] }, b: { bpm: number; beats: number[] }, gain: Float32Array, rate: number): [number[], number[]] {
  const pa = (60 * rate) / a.bpm, pb = (60 * rate) / b.bpm, reach = WINDOW_S * rate;
  if (b.beats[0] - a.beats.at(-1)! > reach) return [a.beats, b.beats];
  const on = extended(a.beats, pa, 1, Math.min(gain.length - 1, b.beats[0] + reach, b.beats.at(-1)!)), back = extended(b.beats, pb, -1, Math.max(0, a.beats.at(-1)! - reach, a.beats[0])), at = (t: number): number => Math.max(gain[t - 1] ?? 0, gain[t] ?? 0, gain[t + 1] ?? 0);
  // best the old tempo can do up to each of its beats, and what the new one does from each of its own
  const before = [0]; let sum = 0;
  for (const t of on) { sum += at(t); before.push(Math.max(before.at(-1)!, sum)); }
  const fits = new Float64Array(back.length);
  for (let j = back.length - 1, after = 0, k = on.length; j >= 0; j--) {
    after += at(back[j]);
    while (k > 0 && on[k - 1] > back[j] - NEAREST * Math.min(pa, pb)) k--;
    // bands change tempo on a beat, so a new count that starts between two old beats needs more to show for it
    const off = Math.min(...[on[k - 1], on[k], on[k + 1]].map((t) => (t === undefined ? pa / 2 : Math.abs(back[j] - t)))) / (pa / 2);
    fits[j] = after + before[k] - OFF_BEAT * Math.min(1, off);
  }
  // the beat on which the tempo changes ends the old count and starts the new one: it fits both, and belongs to the new
  const best = fits.reduce((m, v) => Math.max(m, v), -Infinity), cut = fits.findIndex((v) => v >= best - TIE);
  return [on.filter((t) => t <= back[cut] - NEAREST * Math.min(pa, pb)), back.slice(cut)];
}

/** Keeps the beats that stand out from what lies around them. A quiet stretch between two of the same tempo is counted through. */
function bridge(beats: number[], strength: Float32Array, rate: number): number[] {
  const at = (i: number): number => Math.max(strength[i - 1] ?? 0, strength[i] ?? 0, strength[i + 1] ?? 0), sum = new Float64Array(strength.length + 1);
  for (let i = 0; i < strength.length; i++) sum[i + 1] = sum[i] + at(i);
  const on = new Float64Array(beats.length + 1);
  beats.forEach((b, i) => { on[i + 1] = on[i] + at(b); });
  let lo = 0, hi = 0;
  const clear = beats.map((b, i) => {
    while (beats[lo] < b - LOCAL_S * rate) lo++;
    while (hi < beats.length && beats[hi] <= b + LOCAL_S * rate) hi++;
    // at least a few beats either way, shifted inwards at the ends
    const from = Math.max(0, Math.min(lo, i - FEW, beats.length - 2 * FEW)), to = Math.min(beats.length, Math.max(hi, i + FEW, 2 * FEW)), start = beats[from], stop = Math.min(strength.length, beats[to - 1] + 1);
    const everywhere = (sum[stop] - sum[start]) / (stop - start);
    return to - from >= FEW && everywhere > 1e-4 && (on[to] - on[from]) / (to - from) >= STANDS_OUT * everywhere;
  });
  const out: number[] = [];
  for (let i = 0; i < beats.length;) {
    if (!clear[i]) { i++; continue; }
    let end = i;
    while (end + 1 < beats.length && clear[end + 1]) end++;
    if (end - i + 1 >= FEW) {
      const run = beats.slice(i, end + 1), last = out.at(-1), before = out.slice(-FEW), here = (run.at(-1)! - run[0]) / (run.length - 1);
      if (last !== undefined && run[0] - last <= BRIDGE_S * rate) {
        const step = (before.at(-1)! - before[0]) / (before.length - 1), count = Math.round((run[0] - last) / ((step + here) / 2));
        if (Math.abs(step / here - 1) <= SAME_TEMPO) for (let q = 1; q < count; q++) out.push(Math.round(last + (q * (run[0] - last)) / count));
      }
      out.push(...run);
    }
    i = end + 1;
  }
  return out;
}

/** Cuts a run of beat times into stretches of one tempo each: as few as still fit. */
export function tempoSections(times: number[]): TempoSection[] {
  const n = times.length - 1, out: TempoSection[] = [];
  if (n < 2) return out;
  const steps = times.slice(1).map((t, i) => t - times[i]), whole = steps.map((_, i) => { const near = steps.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b); return near[near.length >> 1]; });
  // a step that is not one beat long is a break, and always ends a stretch
  const broken = steps.map((s, i) => s > 1.7 * whole[i]), logs = steps.map((s, i) => Math.log(broken[i] ? whole[i] : s)), a = new Float64Array(n + 1), b = new Float64Array(n + 1);
  logs.forEach((v, i) => { const near = Math.log(whole[i]), x = near + Math.max(-STRAY_MAX * STRAY, Math.min(STRAY_MAX * STRAY, v - near)); a[i + 1] = a[i] + x; b[i + 1] = b[i] + x * x; });
  const cost = new Float64Array(n + 1).fill(Infinity), cut = new Int32Array(n + 1); cost[0] = 0;
  for (let e = 1; e <= n; e++) for (let s = e - 1; s >= 0; s--) {
    const len = e - s, stray = Math.max(0, b[e] - b[s] - (a[e] - a[s]) ** 2 / len) / (2 * STRAY * STRAY), c = cost[s] + stray + (s ? SPLIT : 0) + (len < SHORT && n >= SHORT ? SPLIT : 0);
    if (c < cost[e]) { cost[e] = c; cut[e] = s; }
    if (broken[s] && s < e - 1) break;
  }
  for (let e = n; e > 0; e = cut[e]) out.push({ from: times[cut[e]], to: times[e], bpm: 60 * Math.exp(-(a[e] - a[cut[e]]) / (e - cut[e])) });
  return out.reverse();
}

const PAIR = 24;

/**
 * One tempo for some runs of beats, by vote: every two beats that lie up to 24 apart say what tempo would lead from one to
 * the other, and the middle vote wins. A place where the count slips spoils only the votes that cross it. `margin` says how
 * far off the winner may be, in beats a minute.
 */
export function fitTempo(runs: number[][]): { bpm: number; margin: number } | null {
  const votes: { bpm: number; weight: number }[] = [];
  let apart = 0;
  for (const t of runs) {
    const gap = Math.min(PAIR, t.length >> 1);
    if (gap < 2) continue;
    for (let i = 0; i + gap < t.length; i++) votes.push({ bpm: (60 * gap) / (t[i + gap] - t[i]), weight: gap });
    apart += t.length / gap;                                            // about this many votes say something of their own
  }
  if (votes.length < 2) return null;
  const middle = (list: { bpm: number; weight: number }[]): number => {
    const sorted = [...list].sort((a, b) => a.bpm - b.bpm), half = sorted.reduce((a, v) => a + v.weight, 0) / 2;
    let sum = 0;
    for (const v of sorted) { sum += v.weight; if (sum >= half) return v.bpm; }
    return sorted.at(-1)!.bpm;
  };
  const bpm = middle(votes), gap = votes.reduce((a, v) => Math.max(a, v.weight), 0), least = (bpm * bpm * 0.006) / (60 * gap);
  return { bpm, margin: Math.max(least, 1.5 * middle(votes.map((v) => ({ bpm: Math.abs(v.bpm - bpm), weight: v.weight })))) / Math.sqrt(apart) };
}
