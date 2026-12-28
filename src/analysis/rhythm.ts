import { BeatTracker } from './beats.ts';
import { type BeatEvidence, type BeatPlace, followBars } from './metre.ts';
import { type Onset, OnsetCurve } from './onsets.ts';

export interface Meter { beats: number; unit: 4 | 8 }
/** `bar` 0 is a pickup. `beat` is fractional, 0 on the first beat, counted in the note value of the time signature. */
export interface BarPosition { bar: number; beat: number }
/** One beat: its place in the bar, and the time signature it is in. In 6/8, 9/8 and 12/8 a beat is three eighths. */
export interface BeatInBar { t: number; bar: number; at: number; beats: number; unit: 4 | 8 }

const SETTLED_S = 5, KEEP_BEATS = 220, WINDOW_BEATS = 72, OPEN_BEATS = 32, MIN_BEATS = 6, MIN_ONSET = 0.12, TEMPO_SPAN_S = 4;
const FAST_BPM = 170, MIN_LEAD = 0.2, EARN_SUPPORT = 0.3, KEEP_SUPPORT = 0.08, SURE_BEATS = 12, GAP_S = 2.5, EVEN = 0.1, HOLD_UPDATES = 4, SLOTS = 4;

// Signs of a real beat: onsets stand out on it, readings a moment apart agree, spacing is even. Harder to earn than to keep.
const EARN = { contrast: 1.7, agree: 0.95, jitter: 0.05 }, KEEP = { contrast: 1.4, agree: 0.85, jitter: 0.1 };

interface Beat { t: number; evidence: BeatEvidence | null; place: BeatPlace | null; bar: number; compound: boolean; sure: boolean }

/** Beats a minute through a run of beat times, by least squares. */
function slope(times: number[]): number | null {
  const n = times.length, mi = (n - 1) / 2, mt = times.reduce((a, v) => a + v, 0) / n;
  if (n < 3) return null;
  let it = 0, ii = 0;
  times.forEach((t, i) => { it += (i - mi) * (t - mt); ii += (i - mi) ** 2; });
  return (60 * ii) / it;
}

const signature = (count: number, compound: boolean, pulse: number): Meter =>
  compound ? { beats: count * 3, unit: 8 } : { beats: count, unit: count >= 5 && pulse >= FAST_BPM ? 8 : 4 };

/** Takes away what all beats share and evens out the features, so that only the differences between beats count. */
function contrasted(patterns: Float32Array[]): Float32Array[] {
  const n = patterns.length, size = patterns[0].length, mean = new Float64Array(size), spread = new Float64Array(size);
  for (const p of patterns) for (let i = 0; i < size; i++) mean[i] += p[i] / n;
  for (const p of patterns) for (let i = 0; i < size; i++) spread[i] += (p[i] - mean[i]) ** 2 / n;
  return patterns.map((p) => {
    const out = p.map((v, i) => (v - mean[i]) / (Math.sqrt(spread[i]) + 0.15)), length = Math.sqrt(out.reduce((a, v) => a + v * v, 0)) || 1;
    return out.map((v) => v / length);
  });
}

/** Tempo, beats and bars, following music that speeds up, slows down, jumps or changes metre. */
export class RhythmTracker {
  readonly #sr: number;
  #curve!: OnsetCurve;
  #tracker!: BeatTracker;
  #onsets: (Onset & { strength: number })[] = [];
  #firstOnset = 0;                       // number of the oldest kept onset frame
  #peakAll = 0; #peakLow = 0;
  #beats: Beat[] = [];
  #changes: { t: number; strength: number }[] = [];
  #sure = false;
  #previous: number[] = [];               // onset frames of the beats found last time
  #agreed: number[] = [];
  #meter: Meter | null = null;
  #candidate: Meter | null = null;        // shown once it has held for a second
  #held = 0;
  #supports: number[] = [];               // evidence for bars in the last two seconds

  constructor(sr: number) { this.#sr = sr; this.reset(); }

  reset(): void {
    this.#curve = new OnsetCurve(this.#sr); this.#tracker = new BeatTracker(this.#curve.rate); this.#onsets = []; this.#firstOnset = 0; this.#peakAll = this.#peakLow = 0;
    this.#beats = []; this.#changes = []; this.#sure = false; this.#previous = []; this.#agreed = []; this.#meter = this.#candidate = null; this.#held = 0; this.#supports = [];
  }

  get beats(): number[] { return this.#beats.map((b) => b.t); }
  get meter(): Meter | null { return this.#sure ? this.#meter : null; }

  /** Quarter notes a minute; dotted quarters in 6/8, 9/8 and 12/8. */
  get bpm(): number | null {
    const pulse = this.#pulse();
    return pulse && this.#meter?.unit === 8 && this.#meter.beats % 3 ? pulse / 2 : pulse;
  }

  push(x: Float32Array): void {
    const fade = Math.exp(-1 / (4 * this.#curve.rate));
    for (const o of this.#curve.push(x)) {
      this.#peakAll = Math.max(o.all, this.#peakAll * fade); this.#peakLow = Math.max(o.low, this.#peakLow * fade);
      const strength = this.#peakAll < MIN_ONSET ? 0 : 0.5 * (o.all / this.#peakAll) + 0.5 * (this.#peakLow > MIN_ONSET ? o.low / this.#peakLow : o.all / this.#peakAll);
      this.#onsets.push({ ...o, strength });
      this.#tracker.push(strength ** 1.5);
    }
  }

  noteChordChange(sec: number, strength: number): void { this.#changes.push({ t: sec, strength }); }

  /** Works out beats and bars again from everything heard so far. */
  update(): void {
    if (!this.#onsets.length) return;
    const now = this.#onsets.at(-1)!.t, found = this.#tracker.decode().map((f) => f - this.#firstOnset).filter((i) => i >= 0 && i < this.#onsets.length);
    this.#sure = found.length >= MIN_BEATS && this.#believable(found, this.#sure ? KEEP : EARN);
    const settled = this.#beats.filter((b) => b.t < now - SETTLED_S), last = settled.at(-1)?.t ?? -1;
    const fresh = this.#sure ? found.map((i) => this.#centre(i)).filter((t) => t > last + 0.12 && t > now - SETTLED_S - 1) : [];
    // the first sure reading may claim everything it can still see
    const early = this.#sure && !settled.length ? found.map((i) => this.#centre(i)) : fresh;
    this.#beats = [...settled, ...early.map((t): Beat => ({ t, evidence: null, place: null, bar: -1, compound: false, sure: this.#beats.some((b) => b.sure && Math.abs(b.t - t) < 0.05) }))];
    if (this.#sure) this.#bars();
    this.#forget(now);
  }

  /** Tempo and time signature at a moment already heard, using everything learned since. */
  readingAt(sec: number): { bpm: number | null; meter: Meter | null } {
    const i = this.#beats.findLastIndex((b) => b.t <= sec + 0.05), b = this.#beats[i];
    if (!b || sec - b.t > 2) return { bpm: null, meter: null };
    const near = this.#beats.slice(Math.max(0, i - 4), i + 5).map((q) => q.t).filter((t) => Math.abs(t - b.t) <= TEMPO_SPAN_S / 2 + 0.1), pulse = slope(near);
    if (!pulse) return { bpm: null, meter: null };
    const meter = b.place && b.sure ? signature(b.place.count, b.compound, pulse) : null;
    return { bpm: meter?.unit === 8 && meter.beats % 3 ? pulse / 2 : pulse, meter };
  }

  /** Beats from a moment on whose place in the bar is certain. */
  beatsFrom(sec: number): BeatInBar[] {
    const pulse = this.#pulse() ?? 0;
    return this.#beats.filter((b) => b.t >= sec && b.place && b.sure).map((b) => ({ t: b.t, bar: b.bar, at: b.place!.at, ...signature(b.place!.count, b.compound, pulse) }));
  }

  positionAt(sec: number): BarPosition | null {
    const i = this.#beats.findLastIndex((b) => b.t <= sec), b = this.#beats[i];
    if (!b?.place) return null;
    const next = this.#beats[i + 1], length = next ? next.t - b.t : this.#pulse() && 60 / this.#pulse()!;
    if (!length || length > 2 || sec - b.t > 2 * length) return null;
    const beat = b.place.at + (sec - b.t) / length;             // linear interpolation between beats
    return { bar: b.bar, beat: b.compound ? 3 * beat : beat };
  }

  #pulse(): number | null {
    if (!this.#sure) return null;
    const end = this.#beats.at(-1)?.t ?? 0, recent = this.#beats.filter((b) => b.t > end - TEMPO_SPAN_S).map((b) => b.t);
    return slope(recent);
  }

  #believable(found: number[], need: typeof EARN): boolean {
    const rate = this.#curve.rate, frames = found.map((i) => i + this.#firstOnset), end = this.#firstOnset + this.#onsets.length;
    const old = this.#previous.filter((f) => f > end - 5 * rate && f < end - rate);
    this.#agreed = [...this.#agreed, old.length ? old.filter((f) => frames.some((g) => Math.abs(f - g) <= 4)).length / old.length : 0].slice(-4);
    this.#previous = frames;
    const steps = frames.filter((f) => f > end - 5 * rate).map((f, i, a) => f - a[i - 1]).slice(1);
    const jitter = steps.length > 1 ? steps.slice(1).reduce((a, s, i) => a + Math.abs(s / steps[i] - 1), 0) / (steps.length - 1) : 1;
    return this.#contrast(found) >= need.contrast && this.#agreed.reduce((a, v) => a + v, 0) / this.#agreed.length >= need.agree && jitter <= need.jitter;
  }

  /** Strength on the beats of the last few seconds against strength everywhere. */
  #contrast(found: number[]): number {
    const span = Math.round(5 * this.#curve.rate), from = Math.max(0, this.#onsets.length - span), on = found.filter((i) => i >= from && i < this.#onsets.length - 3);
    if (on.length < 4) return 0;
    let everywhere = 0;
    for (let i = from; i < this.#onsets.length; i++) everywhere += this.#best(i) / (this.#onsets.length - from);
    return everywhere > 0.001 ? on.reduce((a, i) => a + this.#best(i), 0) / on.length / everywhere : 0;
  }
  #best(i: number): number { return Math.max(this.#onsets[i - 1]?.strength ?? 0, this.#onsets[i].strength, this.#onsets[i + 1]?.strength ?? 0); }

  /** Exact time of a beat: the centre of the onset around it. */
  #centre(i: number): number {
    let sum = 0, time = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(this.#onsets.length - 1, i + 5); k++) { const w = this.#onsets[k].strength ** 2; sum += w; time += w * this.#onsets[k].t; }
    return sum > 0.02 ? time / sum : this.#onsets[i].t;
  }

  #strengthAt(t: number): number {
    const i = Math.round((t - this.#onsets[0].t) * this.#curve.rate);
    return i >= 1 && i < this.#onsets.length ? this.#best(i) : 0;
  }

  #bars(): void {
    // a stretch without a beat starts the count again
    const gap = this.#beats.findLastIndex((b, i) => i > 0 && b.t - this.#beats[i - 1].t > GAP_S);
    const from = Math.max(0, gap, this.#beats.length - WINDOW_BEATS), part = this.#beats.slice(from);
    if (part.length < MIN_BEATS) return;
    part.forEach((b, k) => { const next = part[k + 1]?.t ?? b.t + (b.t - (part[k - 1]?.t ?? b.t - 0.5)); if (!b.evidence || b.t > part.at(-1)!.t - SETTLED_S) b.evidence = this.#hear(b.t, next - b.t) ?? b.evidence; });
    const heard = part.filter((b) => b.evidence);
    if (heard.length < MIN_BEATS) return;

    // three hits per beat, on both thirds, mean 6/8, 9/8 or 12/8; swing only has the second of them
    let thirds = 0, halves = 0;
    const recent = heard.slice(-16);
    recent.forEach((b, k) => { const next = recent[k + 1]; if (!next) return; const d = next.t - b.t; thirds += Math.min(this.#strengthAt(b.t + d / 3), this.#strengthAt(b.t + (2 * d) / 3)); halves += this.#strengthAt(b.t + d / 2); });
    const compound = thirds > 1.5 * halves && thirds / recent.length > 0.05;

    const patterns = contrasted(heard.map((b) => b.evidence!.pattern)), accents = heard.map((b) => b.evidence!.accent), evidence = heard.map((b, k) => {
      const near = accents.slice(Math.max(0, k - 6), k + 7), top = Math.max(...near), low = Math.min(...near);
      return { pattern: patterns[k], accent: top - low > EVEN * top ? (b.evidence!.accent - low) / (top - low) : 0, change: this.#changeNear(b.t, heard[k + 1]?.t ?? b.t + 0.5) };
    });
    const anchor = this.#beats[from - 1]?.place, first = from > 0 && from !== gap && anchor && heard[0] === part[0] ? { count: anchor.count, at: (anchor.at + 1) % anchor.count } : undefined;
    const { places, lead, support } = followBars(evidence, compound ? [2, 3, 4] : [3, 4, 5, 7], first);
    let bar = from > 0 ? this.#beats[from - 1].bar : 0;
    const enough = heard.length >= Math.min(SURE_BEATS, 4 * places.at(-1)!.count);
    if (!enough) { this.#meter = null; this.#supports = []; }              // after a break it has to be earned again
    this.#supports = [...this.#supports, support].slice(-8);
    const steady = this.#supports.reduce((a, v) => a + v, 0) / this.#supports.length, sure = enough && lead >= MIN_LEAD && (this.#meter ? steady >= KEEP_SUPPORT : support >= EARN_SUPPORT);
    // older bars have had their hindsight and stay as they are; newer ones are read again
    const settled = Math.max(0, heard.length - OPEN_BEATS);
    heard.forEach((b, k) => {
      if (k < settled && b.place) { bar = b.bar; return; }
      if (places[k].at === 0) bar++;
      b.place = places[k]; b.bar = bar; b.compound = compound; b.sure ||= sure;
    });

    const { count } = places.at(-1)!, pulse = this.#pulse() ?? 0;
    if (!sure) return;
    const next = signature(count, compound, pulse);
    const same = (m: Meter | null): boolean => m?.beats === next.beats && m.unit === next.unit;
    this.#held = same(this.#candidate) ? this.#held + 1 : 1;
    this.#candidate = next;
    if (!this.#meter || same(this.#meter) || this.#held >= HOLD_UPDATES) this.#meter = next;
  }

  #changeNear(t: number, next: number): number {
    const d = next - t;
    let best = 0;
    for (const c of this.#changes) { const off = Math.abs(c.t - t) / d; if (off < 0.6) best = Math.max(best, c.strength * (1 - off / 0.6)); }
    return best;
  }

  #hear(t: number, length: number): BeatEvidence | null {
    const start = this.#onsets[0].t, at = (s: number) => Math.round((s - start) * this.#curve.rate), a = at(t), z = at(t + length);
    if (a < 1 || z > this.#onsets.length) return null;
    const size = this.#onsets[0].bands.length, half = size / 2, pattern = new Float32Array(SLOTS * half + 12);
    let accent = 0;
    for (let i = Math.max(0, a - 2); i < z - 2; i++) {
      const o = this.#onsets[i], slot = Math.min(SLOTS - 1, Math.max(0, Math.floor(((i - a + 2) / (z - a)) * SLOTS)));
      for (let b = 0; b < size; b++) pattern[slot * half + (b >> 1)] += o.bands[b];
      for (let k = 0; k < 12; k++) pattern[SLOTS * half + k] += o.chroma[k];
      if (i <= a + 4) accent += o.all + o.low;
    }
    for (let i = 0; i < pattern.length; i++) pattern[i] = Math.log1p(pattern[i]);
    return { accent, change: 0, pattern };
  }

  #forget(now: number): void {
    const cut = this.#onsets.findIndex((o) => o.t >= now - 14);
    if (cut > 200) { this.#onsets.splice(0, cut); this.#firstOnset += cut; }
    if (this.#beats.length > KEEP_BEATS) this.#beats.splice(0, this.#beats.length - KEEP_BEATS);
    this.#changes = this.#changes.filter((c) => c.t > now - 60);
  }
}
