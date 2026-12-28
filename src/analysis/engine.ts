import type { ChordModel, ModelFrames } from '../model/models.ts';
import { BassReader } from './bass.ts';
import { refineFlatFive, scoreFrames, STATES } from './chordSpace.ts';
import { ChromaStream } from './chroma.ts';
import { CQT_HOP, CQT_SR, StreamingCqt } from './cqt.ts';
import { type KeyReading, KeyTracker } from './keyTracker.ts';
import { findPeaks, SteadyPeaks } from './peaks.ts';
import { type BarPosition, type BeatInBar, type Meter, RhythmTracker } from './rhythm.ts';
import { decideBass, renameByBass } from './slash.ts';
import { TuningEstimator } from './tuning.ts';
import type { ChordLabel } from './types.ts';
import { viterbi } from './viterbi.ts';

/** Seconds of sound the model reads, and how much of it must lie after a chord change before it is announced. */
export const WINDOW_S = 5, LOOKAHEAD_S = 1.2;
export const SWITCH_PENALTY = 30, SILENCE_DB = -55;            // tuned in Task 17
const WINDOW_FRAMES = Math.ceil((WINDOW_S * CQT_SR) / CQT_HOP), RETUNE_CENTS = 10, REVISE_AFTER_S = 0.8;

/** `id` stays the same when a chord is announced again with a better name. Times count from the last reset, in seconds. */
/** What the panel shows besides chords, at one moment already heard. */
export interface Reading { key: KeyReading | null; bpm: number | null; meter: Meter | null; position: BarPosition | null }
export interface ChordEvent { id: number; startSec: number; label: ChordLabel | null; revised: boolean }

const seconds = (frame: number): number => (frame * CQT_HOP) / CQT_SR;
const addTo = (sum: Float32Array, from: ArrayLike<number>, at = 0): void => { for (let i = 0; i < sum.length; i++) sum[i] += from[at + i]; };
const share = (sum: Float32Array, n: number): Float32Array => (n ? sum.map((v) => v / n) : sum);

/** What has been heard under one chord so far. */
class Evidence {
  readonly model = new Float32Array(13);
  readonly dsp = new Float32Array(12);
  readonly chroma = new Float32Array(12);
  frames = 0;
  readings = 0;
  copy(): Evidence { const e = new Evidence(); addTo(e.model, this.model); addTo(e.dsp, this.dsp); addTo(e.chroma, this.chroma); e.frames = this.frames; e.readings = this.readings; return e; }
}
interface Open { id: number; state: number; start: number; heard: Evidence; label: ChordLabel | null; revised: boolean }
interface Sample { t: number; values: Float32Array }

/** Sound in, timed chords out. Knows nothing about browsers. */
export class ChordEngine {
  readonly #model: ChordModel;
  #run = 0;                                   // rises on reset, so late answers can be recognised
  #cqt!: StreamingCqt;
  #chroma!: ChromaStream;
  #bass!: BassReader;
  #steady!: SteadyPeaks;
  #tuning!: TuningEstimator;
  #applied = 0;
  #total = 0;
  #levels: { t: number; db: number }[] = [];
  #bassHeard: Sample[] = [];
  #chromaHeard: Sample[] = [];
  #rhythm!: RhythmTracker;
  #keys!: KeyTracker;
  #keyLog: { t: number; reading: KeyReading | null }[] = [];     // changes only
  #committed = 0;                             // frames before this are settled
  #lastState = 0;
  #recent: number[] = [];                     // settled states, ending at #committed
  #open: Open | null = null;
  #nextId = 1;

  constructor(model: ChordModel) { this.#model = model; this.reset(); }

  /** Latest key, for spelling chords as they are announced. */
  get key(): KeyReading | null { return this.#keys.current; }

  readingAt(sec: number): Reading {
    return { key: this.#keyLog.findLast((k) => k.t <= sec)?.reading ?? null, ...this.#rhythm.readingAt(sec), position: this.#rhythm.positionAt(sec) };
  }
  beatsFrom(sec: number): BeatInBar[] { return this.#rhythm.beatsFrom(sec); }
  /** Chords that start before this moment are all known. */
  get knownUntil(): number { return seconds(this.#committed); }
  get tuningCents(): number { return this.#applied; }

  /** Forgets everything, for a new song or after a skip. */
  reset(): void {
    this.#run++;
    this.#cqt = new StreamingCqt(0, WINDOW_S + 1); this.#chroma = new ChromaStream(CQT_SR); this.#bass = new BassReader(CQT_SR);
    this.#steady = new SteadyPeaks(); this.#tuning = new TuningEstimator(); this.#applied = 0; this.#total = 0;
    this.#levels = []; this.#bassHeard = []; this.#chromaHeard = []; this.#rhythm = new RhythmTracker(CQT_SR); this.#keys = new KeyTracker(); this.#keyLog = [];
    this.#committed = 0; this.#recent = []; this.#open = null;
  }

  /** Mono sound at 22.05 kHz. */
  push(x: Float32Array): void {
    this.#total += x.length;
    this.#cqt.push(x);
    this.#rhythm.push(x);
    for (const { t, bass } of this.#bass.push(x)) this.#bassHeard.push({ t, values: bass });
    for (const f of this.#chroma.push(x)) {
      this.#levels.push({ t: f.t, db: f.levelDb });
      if (f.levelDb < SILENCE_DB) continue;
      this.#chromaHeard.push({ t: f.t, values: f.chromaLin });
      this.#tuning.push(this.#steady.push(findPeaks(f.mag, CQT_SR, this.#chroma.fftSize)));
    }
  }

  /** Reads what has arrived and returns the chords that have become certain. Call it every quarter second. */
  async update(): Promise<ChordEvent[]> {
    const run = this.#run;
    this.#retune();
    this.#rhythm.update();
    const { data, frames, firstFrame } = this.#cqt.window(WINDOW_FRAMES), now = this.#total;
    const limit = Math.floor((now - LOOKAHEAD_S * CQT_SR) / CQT_HOP);
    if (!frames || limit <= this.#committed) return [];
    const heard = await this.#model.run(data, frames);
    if (run !== this.#run) return [];

    const path = this.#decode(heard, firstFrame), out: ChordEvent[] = [];
    const from = Math.max(this.#committed, firstFrame);
    for (let f = from; f < limit; f++) {
      const state = path[f - firstFrame];
      if (!this.#open || state !== this.#open.state) { this.#announce(out, heard, path, firstFrame, f); this.#open = { id: this.#nextId++, state, start: f, heard: new Evidence(), label: null, revised: false }; this.#announce(out, heard, path, firstFrame, f, true); }
      this.#take(this.#open!.heard, heard, f - firstFrame);
      this.#recent.push(state);
    }
    this.#announce(out, heard, path, firstFrame, limit);
    for (const e of out) if (!e.revised) this.#rhythm.noteChordChange(e.startSec, 1);
    this.#followKey(limit);
    this.#committed = limit; this.#lastState = this.#open?.state ?? 0;
    this.#forget();
    return out;
  }

  #followKey(limit: number): void {
    const from = seconds(this.#committed), to = seconds(limit), pitches = new Float32Array(12);
    for (const r of this.#chromaHeard) if (r.t >= from && r.t < to) addTo(pitches, r.values);
    const top = Math.max(...pitches) || 1;
    this.#keys.push(this.#open?.label ?? null, to - from, pitches.map((v) => (v / top) * (to - from)));
    const reading = this.#keys.current, last = this.#keyLog.at(-1)?.reading;
    if (reading?.signature !== last?.signature || reading?.key?.tonic !== last?.key?.tonic || reading?.key?.mode !== last?.key?.mode) this.#keyLog.push({ t: to, reading });
    if (this.#keyLog.length > 200) this.#keyLog.shift();
  }

  #retune(): void {
    const cents = this.#tuning.cents;
    if (cents === null || Math.abs(cents - this.#applied) <= RETUNE_CENTS) return;
    this.#applied = cents;
    this.#cqt.tune(cents); this.#chroma.tune(cents); this.#bass.tune(cents);
  }

  #decode(heard: ModelFrames, firstFrame: number): Int32Array {
    const k = STATES.length, scores = scoreFrames(heard);
    let l = 0;
    for (let f = 0; f < heard.frames; f++) {
      const t = seconds(firstFrame + f);
      while (l + 1 < this.#levels.length && Math.abs(this.#levels[l + 1].t - t) <= Math.abs(this.#levels[l].t - t)) l++;
      if (this.#levels[l] && this.#levels[l].db < SILENCE_DB) { scores.fill(-50, f * k, (f + 1) * k); scores[f * k] = 0; }
    }
    const settled = firstFrame - (this.#committed - this.#recent.length);
    return viterbi(scores, k, SWITCH_PENALTY, firstFrame < this.#committed ? this.#recent[settled] : this.#committed ? this.#lastState : undefined);
  }

  /** Adds one settled frame, and the readings that belong to it, to a chord. */
  #take(e: Evidence, heard: ModelFrames, row: number): void { addTo(e.model, heard.bass, row * 13); e.frames++; }

  /** Names the open chord from everything heard so far, including the part that is not settled yet, and reports news. */
  #announce(out: ChordEvent[], heard: ModelFrames, path: Int32Array, firstFrame: number, until: number, isNew = false): void {
    const open = this.#open;
    if (!open) return;
    let end = until;
    while (end - firstFrame < path.length && path[end - firstFrame] === open.state) end++;
    const all = open.heard.copy(), start = seconds(open.start), stop = seconds(end);
    for (let f = until; f < end; f++) this.#take(all, heard, f - firstFrame);
    for (const r of this.#bassHeard) if (r.t >= start && r.t < stop) { addTo(all.dsp, r.values); all.readings++; }
    for (const r of this.#chromaHeard) if (r.t >= start && r.t < stop) addTo(all.chroma, r.values);
    const label = this.#name(open.state, all, stop - start);
    if (isNew) { open.label = label; out.push({ id: open.id, startSec: start, label, revised: false }); return; }
    if (open.revised || !label || !open.label || stop - start < REVISE_AFTER_S || label.bass === label.root || label.bass === open.label.bass) return;
    open.label = label; open.revised = true;
    out.push({ id: open.id, startSec: start, label, revised: true });
  }

  #name(state: number, e: Evidence, durSec: number): ChordLabel | null {
    const s = STATES[state];
    if (!s) return null;
    const quality = refineFlatFive(s.quality, s.root, e.chroma);
    const bass = decideBass(s.root, quality, share(e.model, e.frames), share(e.dsp, e.readings), durSec);
    return renameByBass({ root: s.root, quality, bass });
  }

  /** Keeps only what the next window can still need. */
  #forget(): void {
    if (this.#recent.length > WINDOW_FRAMES + 8) this.#recent = this.#recent.slice(-WINDOW_FRAMES - 8);
    const open = this.#open, old = seconds(this.#committed) - WINDOW_S - 1;
    if (open && seconds(open.start) < old) {
      // fold readings about to be dropped into the open chord
      for (const r of this.#bassHeard) if (r.t < old && r.t >= seconds(open.start)) { addTo(open.heard.dsp, r.values); open.heard.readings++; }
      for (const r of this.#chromaHeard) if (r.t < old && r.t >= seconds(open.start)) addTo(open.heard.chroma, r.values);
    }
    const keep = (r: { t: number }): boolean => r.t >= old;
    this.#levels = this.#levels.filter(keep); this.#bassHeard = this.#bassHeard.filter(keep); this.#chromaHeard = this.#chromaHeard.filter(keep);
  }
}
