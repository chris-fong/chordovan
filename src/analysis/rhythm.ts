import { type BeatEvidence, followBars } from './metre.ts';
import { type Onset, OnsetCurve } from './onsets.ts';
import { TempoLock, type TempoSection } from './tempo.ts';

export interface Meter { beats: number; unit: 4 | 8 }
/** `bar` 0 is a pickup. `beat` is fractional, 0 on the first beat, counted in the note value of the time signature. */
export interface BarPosition { bar: number; beat: number }
/** One beat: its place in the bar, and the time signature it is in. In 6/8, 9/8 and 12/8 a beat is three eighths. */
export interface BeatInBar { t: number; bar: number; at: number; beats: number; unit: 4 | 8 }

const KEEP_S = 600, MIN_ONSET = 0.12, FAST_BPM = 170, EVEN = 0.1, SLOTS = 4, AROUND = 36, LULL_S = 30, CLEAR = 14, STANDS = 0.6, OTHER_TEMPO = 0.04, LEFT_S = 3, FRESH_S = 8, AGREED = 6;
const EVEN_BEATS = 8, EARN_SUPPORT = 0.3, KEEP_SUPPORT = 0.08, SURE_BEATS = 12, MIN_LEAD = 0.2, POLLED_BEATS = 32, MAJORITY = 0.6;

interface Beat { t: number; bar: number; at: number; count: number; compound: boolean; sure: boolean; section: TempoSection; shown: Meter | null }

const signature = (count: number, compound: boolean, pulse: number): Meter =>
  compound ? { beats: count * 3, unit: 8 } : { beats: count, unit: count >= 5 && pulse >= FAST_BPM ? 8 : 4 };

/** Takes away what the beats around each beat share and evens out the features, so that only differences between beats count. */
function contrasted(patterns: Float32Array[]): Float32Array[] {
  const n = patterns.length, size = patterns[0].length, sum = new Float64Array((n + 1) * size), squares = new Float64Array((n + 1) * size);
  patterns.forEach((p, i) => { for (let k = 0; k < size; k++) { sum[(i + 1) * size + k] = sum[i * size + k] + p[k]; squares[(i + 1) * size + k] = squares[i * size + k] + p[k] * p[k]; } });
  return patterns.map((p, i) => {
    const from = Math.max(0, Math.min(i - AROUND, n - 2 * AROUND)), to = Math.min(n, Math.max(i + AROUND, 2 * AROUND)), out = new Float32Array(size);
    let length = 0;
    for (let k = 0; k < size; k++) {
      const mean = (sum[to * size + k] - sum[from * size + k]) / (to - from), spread = Math.sqrt(Math.max(0, (squares[to * size + k] - squares[from * size + k]) / (to - from) - mean * mean));
      out[k] = (p[k] - mean) / (spread + 0.15); length += out[k] * out[k];
    }
    return out.map((v) => v / (Math.sqrt(length) || 1));
  });
}

/** Tempo, beats and bars, decided by the whole song as heard so far: nothing is settled by one moment alone. */
export class RhythmTracker {
  readonly #sr: number;
  readonly #keepS: number;
  #curve!: OnsetCurve;
  #lock!: TempoLock;
  #onsets: Onset[] = [];
  #strength: number[] = [];
  #dropped = 0;
  #peakAll = 0; #peakLow = 0;
  #changes: { t: number; strength: number }[] = [];
  #beats: Beat[] = [];
  #sections: TempoSection[] = [];
  #heard = new Map<string, { accent: number; pattern: Float32Array }>();
  #rival: { bpm: number; times: number } | null = null;
  #tempos: TempoLock['tempos'] = [];
  #edge: number | null = null;            // tempo to show now
  readonly #steady = new Map<TempoSection, number>();     // and for every stretch
  #home: Meter | null = null;             // what most of the song is in
  #seen = new Map<string, number>();      // how many updates running each new time signature has been found
  #agreed = AGREED;                       // how many updates running a new finding needs before it shows
  #settled = false;                       // a time signature has been earned; keeping it takes less

  constructor(sr: number, keepS = KEEP_S) { this.#sr = sr; this.#keepS = keepS; this.reset(); }

  reset(): void {
    this.#curve = new OnsetCurve(this.#sr); this.#lock = new TempoLock(this.#curve.rate, this.#keepS); this.#onsets = []; this.#strength = []; this.#dropped = 0; this.#peakAll = this.#peakLow = 0;
    this.#changes = []; this.#beats = []; this.#sections = []; this.#heard.clear(); this.#settled = false; this.#rival = this.#edge = null; this.#home = null; this.#seen.clear(); this.#steady.clear();
  }

  get beats(): number[] { return this.#beats.map((b) => b.t); }
  get meter(): Meter | null { return this.readingAt(this.#now).meter; }
  /** Quarter notes a minute; dotted quarters in 6/8, 9/8 and 12/8. */
  get bpm(): number | null { return this.readingAt(this.#now).bpm; }
  get #now(): number { return this.#onsets.at(-1)?.t ?? 0; }

  push(x: Float32Array): void {
    const fade = Math.exp(-1 / (4 * this.#curve.rate)), fresh: number[] = [];
    for (const o of this.#curve.push(x)) {
      this.#peakAll = Math.max(o.all, this.#peakAll * fade); this.#peakLow = Math.max(o.low, this.#peakLow * fade);
      this.#onsets.push(o); fresh.push(this.#peakAll < MIN_ONSET ? 0 : 0.5 * (o.all / this.#peakAll) + 0.5 * (this.#peakLow > MIN_ONSET ? o.low / this.#peakLow : o.all / this.#peakAll));
    }
    this.#strength.push(...fresh); this.#lock.push(fresh);
    const extra = this.#lock.dropped - this.#dropped;
    if (extra > 0) { this.#onsets.splice(0, extra); this.#strength.splice(0, extra); this.#dropped += extra; this.#heard.clear(); this.#changes = this.#changes.filter((c) => c.t > this.#onsets[0].t); }
  }

  noteChordChange(sec: number, strength: number): void { this.#changes.push({ t: sec, strength }); }

  /** Works out tempo, beats and bars again from everything heard so far. `whole` says nothing more is to come: what is found now stands. */
  update(whole = false): void {
    if (!this.#onsets.length) return;
    this.#agreed = whole ? 1 : AGREED;
    const frames = this.#lock.beats().map((f) => f - this.#dropped), times = frames.map((i) => this.#centre(i));
    this.#tempos = this.#lock.tempos;
    this.#sections = this.#tempos.map((q, i): TempoSection => ({ from: times[q.first], to: times[(this.#tempos[i + 1]?.first ?? times.length) - 1], bpm: q.bpm }));
    if (!this.#sections.length) { this.#beats = []; return; }
    let k = 0;
    this.#beats = times.map((t, i) => { while (k + 1 < this.#tempos.length && this.#tempos[k + 1].first <= i) k++; return { t, bar: 0, at: 0, count: 0, compound: false, sure: false, section: this.#sections[k], shown: null }; });
    this.#hold();
    this.#bars();                                                  // judged where the players hit
    if (whole) this.#even();
    this.#show();
  }

  /** Tempo and time signature at a moment already heard, using everything learned since. */
  readingAt(sec: number): { bpm: number | null; meter: Meter | null } {
    // a lull keeps the tempo and the time signature it interrupted
    const b = this.#beats[this.#beats.findLastIndex((q) => q.t <= sec + 0.05)];
    if (!b || sec - b.t > LULL_S) return { bpm: null, meter: null };
    const pulse = this.#steady.get(b.section) ?? null, meter = b.shown && sec - b.t > 2 ? this.#home : b.shown;
    return { bpm: pulse && meter?.unit === 8 && meter.beats % 3 ? pulse / 2 : pulse, meter };
  }

  /** Beats from a moment on whose place in the bar is certain. In a lull they are counted on at the tempo it interrupted. */
  beatsFrom(sec: number): BeatInBar[] {
    const out = this.#beats.filter((b) => b.sure).map((b): BeatInBar => ({ t: b.t, bar: b.bar, at: b.at, ...signature(b.count, b.compound, b.section.bpm) })), last = this.#beats.at(-1);
    if (last?.sure) for (let k = 1, { bar, at } = last, step = 60 / last.section.bpm; last.t + k * step <= Math.min(this.#now, last.t + LULL_S); k++) {
      at = (at + 1) % last.count; if (at === 0) bar++;
      out.push({ t: last.t + k * step, bar, at, ...signature(last.count, last.compound, last.section.bpm) });
    }
    return out.filter((b) => b.t >= sec);
  }

  positionAt(sec: number): BarPosition | null {
    const i = this.#beats.findLastIndex((q) => q.t <= sec), b = this.#beats[i], next = this.#beats[i + 1];
    if (!b?.count) return null;
    const step = 60 / b.section.bpm, length = next && next.t - b.t < 1.7 * step ? next.t - b.t : step;
    if (sec - b.t > 2 * length) return null;
    const beat = b.at + (sec - b.t) / length;                    // linear interpolation between beats
    return { bar: b.bar, beat: b.compound ? 3 * beat : beat };
  }

  /** Players land a little before or after the beat. With the whole song there, each beat goes where a straight line through its neighbours in the same tempo puts it. */
  #even(): void {
    const beats = this.#beats, t = beats.map((b) => b.t);
    beats.forEach((b, i) => {
      let a = i, z = i; const step = 60 / b.section.bpm, joined = (p: number, q: number): boolean => beats[p]?.section === b.section && beats[q]?.section === b.section && t[q] - t[p] < 1.5 * step;
      while (i - a < EVEN_BEATS && joined(a - 1, a)) a--;
      while (z - i < EVEN_BEATS && joined(z, z + 1)) z++;
      const n = z - a + 1; if (n < 4) return;
      let k = 0, m = 0, kk = 0, km = 0;
      for (let j = a; j <= z; j++) { const x = j - i, y = t[j] - t[i]; k += x; m += y; kk += x * x; km += x * y; }
      const slope = (n * km - k * m) / (n * kk - k * k); b.t = t[i] + (m - slope * k) / n;
    });
  }

  /**
   * The tempo to show, a whole number. It appears once its exact tempo clearly fits all the beats better than any other, and
   * stands until another one fits as clearly.
   */
  #hold(): void {
    this.#steady.clear();
    this.#sections.forEach((q, i) => { if (this.#tempos[i].lead >= CLEAR) this.#steady.set(q, Math.round(q.bpm)); });
    const last = this.#sections.at(-1)!, { bpm, lead } = this.#tempos.at(-1)!, whole = Math.round(bpm);
    if (lead >= CLEAR && whole !== this.#edge && (this.#edge === null || Math.abs(bpm - this.#edge) > STANDS)) {
      this.#rival = { bpm: whole, times: this.#rival?.bpm === whole ? this.#rival.times + 1 : 1 };
      if (this.#rival.times >= this.#agreed) { this.#edge = whole; this.#rival = null; }
    } else this.#rival = null;
    // a stretch that has left the old tempo shows nothing until its own is clear
    const left = this.#edge !== null && Math.abs(bpm / this.#edge - 1) > OTHER_TEMPO && last.to - last.from >= LEFT_S;
    if (this.#edge === null || left) this.#steady.delete(last); else this.#steady.set(last, this.#edge);
  }

  /** What to show at each beat: a new time signature has to last three bars, and an odd one to start with, four. */
  #show(): void {
    const tally = new Map<string, { n: number; meter: Meter }>(), same = (a: Meter, b: Meter): boolean => a.beats === b.beats && a.unit === b.unit;
    const seen = new Map<string, number>();
    let shown: Meter | null = null;
    for (let i = 0; i < this.#beats.length;) {
      const b = this.#beats[i], meter = signature(b.count || 4, b.compound, b.section.bpm);
      let end = i;
      while (end < this.#beats.length && this.#beats[end].sure === b.sure && same(signature(this.#beats[end].count || 4, this.#beats[end].compound, this.#beats[end].section.bpm), meter)) end++;
      const odd = b.count >= 5;
      if (b.sure && end - i >= (shown ? 3 : odd ? 4 : 0) * b.count) {
        // the newest bars may yet be read differently: a change there has to be found again and again before it shows
        const fresh = (shown ? !same(shown, meter) : odd) && this.#now - this.#beats[end - 1].t < FRESH_S && !(this.#home && same(this.#home, meter)), key = `${meter.beats}/${meter.unit}`;
        if (fresh) seen.set(key, (this.#seen.get(key) ?? 0) + 1);
        if (!fresh || seen.get(key)! >= this.#agreed) shown = meter;
      }
      for (let k = i; k < end; k++) this.#beats[k].shown = b.sure ? shown : null;
      if (b.sure) { const key = `${meter.beats}/${meter.unit}`, v = tally.get(key) ?? { n: 0, meter }; v.n += end - i; tally.set(key, v); }
      i = end;
    }
    this.#seen = seen;
    this.#home = [...tally.values()].sort((a, b) => b.n - a.n)[0]?.meter ?? null;
  }

  #best(i: number): number { return Math.max(this.#strength[i - 1] ?? 0, this.#strength[i] ?? 0, this.#strength[i + 1] ?? 0); }
  #strengthAt(t: number): number { return this.#best(Math.round((t - this.#onsets[0].t) * this.#curve.rate)); }

  /** Exact time of a beat: the centre of the onset around it. */
  #centre(i: number): number {
    let sum = 0, time = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(this.#onsets.length - 1, i + 5); k++) { const w = this.#strength[k] ** 2; sum += w; time += w * this.#onsets[k].t; }
    return sum > 0.02 ? time / sum : this.#onsets[i].t;
  }

  #bars(): void {
    // a break in the beat, or a new tempo that is no smooth step from the last, starts the count again
    let from = 0, bar = 0;
    const beats = this.#beats;
    for (let i = 1; i <= beats.length; i++) if (i === beats.length || beats[i].t - beats[i - 1].t > 1.7 * (60 / beats[i - 1].section.bpm)) { bar = this.#count(beats.slice(from, i), bar); from = i; }
  }

  /** Places one unbroken run of beats in bars. Returns the number of its last bar. */
  #count(run: Beat[], bar: number): number {
    const heard = run.map((b, i) => this.#hear(b.t, (run[i + 1]?.t ?? b.t + 60 / b.section.bpm) - b.t));
    const whole = run;
    while (heard.length && !heard.at(-1)) { heard.pop(); run = run.slice(0, -1); }
    if (run.length < 4) return bar;
    // three hits per beat, on both thirds, mean 6/8, 9/8 or 12/8; swing only has the second of them
    const split = new Map<TempoSection, { thirds: number; halves: number; n: number }>();
    run.forEach((b, i) => { const next = run[i + 1]; if (!next) return; const d = next.t - b.t, s = split.get(b.section) ?? { thirds: 0, halves: 0, n: 0 }; s.thirds += Math.min(this.#strengthAt(b.t + d / 3), this.#strengthAt(b.t + (2 * d) / 3)); s.halves += this.#strengthAt(b.t + d / 2); s.n++; split.set(b.section, s); });
    const isCompound = (q: TempoSection): boolean => { const s = split.get(q); return !!s && s.thirds > 1.5 * s.halves && s.thirds / s.n > 0.05; };
    for (let i = 0; i < run.length;) {
      let end = i; const compound = isCompound(run[i].section);
      while (end < run.length && isCompound(run[end].section) === compound) end++;
      bar = this.#place(run.slice(i, end), heard.slice(i, end) as { accent: number; pattern: Float32Array }[], compound, bar); i = end;
    }
    // the newest beats have not been heard to their end yet: count on
    for (let i = run.length; i < whole.length; i++) { const { at, count, compound, sure } = whole[i - 1], next = (at + 1) % count; if (next === 0) bar++; Object.assign(whole[i], { at: next, count, compound, sure, bar }); }
    return bar;
  }

  #place(run: Beat[], heard: { accent: number; pattern: Float32Array }[], compound: boolean, bar: number): number {
    const patterns = contrasted(heard.map((h) => h.pattern)), evidence: BeatEvidence[] = heard.map((h, k) => {
      const near = heard.slice(Math.max(0, k - 6), k + 7).map((q) => q.accent), top = Math.max(...near), low = Math.min(...near);
      return { pattern: patterns[k], accent: top - low > EVEN * top ? (h.accent - low) / (top - low) : 0, change: this.#changeNear(run[k].t, run[k + 1]?.t ?? run[k].t + 60 / run[k].section.bpm) };
    });
    // poll the whole stretch first, then read it again with the winner as its home
    const counts = compound ? [2, 3, 4] : [3, 4, 5, 7], restarts = new Set(run.flatMap((b, k) => (k && b.section !== run[k - 1].section ? [k] : []))), first = followBars(evidence, counts, undefined, undefined, restarts), votes = counts.map((c) => first.places.filter((q) => q.count === c).length);
    const most = Math.max(...votes), { places, supports } = followBars(evidence, counts, counts[votes.indexOf(most)], undefined, restarts);
    const elected = first.lead >= MIN_LEAD || (run.length >= POLLED_BEATS && most >= MAJORITY * run.length);
    const enough = run.length >= Math.min(SURE_BEATS, 4 * places.at(-1)!.count), earned = supports.some((s) => s >= EARN_SUPPORT);
    if (enough && earned && elected) this.#settled = true;
    run.forEach((b, k) => {
      if (places[k].at === 0) bar++;
      b.bar = bar; b.at = places[k].at; b.count = places[k].count; b.compound = compound; b.sure = enough && this.#settled && (earned || supports[k] >= KEEP_SUPPORT);
    });
    return bar;
  }

  #changeNear(t: number, next: number): number {
    const d = next - t;
    let best = 0;
    for (const c of this.#changes) { const off = Math.abs(c.t - t) / d; if (off < 0.6) best = Math.max(best, c.strength * (1 - off / 0.6)); }
    return best;
  }

  #hear(t: number, length: number): { accent: number; pattern: Float32Array } | null {
    const start = this.#onsets[0].t, frame = (s: number) => Math.round((s - start) * this.#curve.rate), a = frame(t), z = frame(t + length), key = `${a + this.#dropped} ${z - a}`, known = this.#heard.get(key);
    if (known) return known;
    if (a < 0 || z > this.#onsets.length) return null;
    const size = this.#onsets[0].bands.length, half = size / 2, pattern = new Float32Array(SLOTS * half + 12);
    let accent = 0;
    for (let i = Math.max(0, a - 2); i < z - 2; i++) {
      const o = this.#onsets[i], slot = Math.min(SLOTS - 1, Math.max(0, Math.floor(((i - a + 2) / (z - a)) * SLOTS)));
      for (let b = 0; b < size; b++) pattern[slot * half + (b >> 1)] += o.bands[b];
      for (let k = 0; k < 12; k++) pattern[SLOTS * half + k] += o.chroma[k];
      if (i <= a + 4) accent += o.all + o.low;
    }
    for (let i = 0; i < pattern.length; i++) pattern[i] = Math.log1p(pattern[i]);
    const out = { accent, pattern };
    if (this.#heard.size > 8000) this.#heard.clear();
    this.#heard.set(key, out);
    return out;
  }
}
