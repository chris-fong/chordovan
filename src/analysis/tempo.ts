const SLOWEST = 48, FASTEST = 235;
// The poll: each stretch of the song votes for the tempos at which it repeats itself
const POLL_S = 8, POLL_EVERY_S = 4, POLL_STEP = 1.012, POLL_BEATS = 4, CLEAR = 0.08;
// The lock: what a beat gains, and what it costs to drift, to change tempo, or to use a tempo with few votes
const ZONE = 3, REST = 13, MISSED = -3, DRIFT = 60, DRIFT_MAX = 0.08, CHANGE = 40, UNVOTED = 1.2, USUAL_BPM = 115, USUAL_SPREAD = 0.8, PRIOR = 0.35;
const LOCAL_S = 4, STANDS_OUT = 1.6, FEW = 6, BRIDGE_S = 30, SAME_TEMPO = 0.03;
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
      const a = Math.min(0.98, Math.max(0.01, strength[i] ** 1.5));
      this.#strength[this.#n] = strength[i]; this.#hit[this.#n++] = Math.log(a) - Math.log((1 - a) / REST);
    }
  }

  beats(): number[] {
    const n = this.#n, rate = this.#rate, periods = this.#periods, k = periods.length;
    if (n < 2 * rate) return [];
    if (!this.#polledAt || (n >= this.#polledAt * POLL_AGAIN && n >= this.#polledAt + POLL_AGAIN_S * rate) || n >= this.#polledAt + 20 * rate) this.#poll();
    if (!this.#prior.length) return [];
    this.#score(n);
    let t = n - 1;
    for (let q = Math.max(0, n - periods[k - 1]); q < n; q++) if (this.#top[q] > this.#top[t]) t = q;
    const beats: number[] = [];
    for (let i = this.#topAt[t]; ;) { beats.push(t); const f = this.#from[t * k + i]; if (f === NONE) break; t -= periods[i]; i = f; }
    return bridge(beats.reverse(), this.#strength.subarray(0, n), rate).map((b) => b + this.#dropped);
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
