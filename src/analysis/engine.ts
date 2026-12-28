import type { ChordModel, ModelFrames } from '../model/models.ts';
import { BassReader } from './bass.ts';
import { refineFlatFive, scoreFrames, STATES } from './chordSpace.ts';
import { ChromaStream } from './chroma.ts';
import { CQT_HOP, CQT_SR, StreamingCqt } from './cqt.ts';
import { changeCosts, DECODE, decodeChords, splitState } from './decode.ts';
import { type KeyReading, KeyTracker } from './keyTracker.ts';
import { Printer } from './fingerprint.ts';
import { findPeaks, SteadyPeaks } from './peaks.ts';
import { type BarPosition, type BeatInBar, type Meter, RhythmTracker } from './rhythm.ts';
import { renameByBass } from './slash.ts';
import { TuningEstimator } from './tuning.ts';
import type { ChordLabel } from './types.ts';

/** Seconds of sound the model reads, and how much of it must lie after a chord change before it is announced. */
export const WINDOW_S = 5, LOOKAHEAD_S = 1.2;
export const SILENCE_DB = -55;
const RETUNE_CENTS = 10, SETTLE_S = 0.5, SHORTEST = 11, KEY_FRAMES = 12;

/** `id` stays the same when a chord is announced again with a better name. Times count from the last reset, in seconds. */
/** What the panel shows besides chords, at one moment already heard. */
export interface Reading { key: KeyReading | null; bpm: number | null; meter: Meter | null; position: BarPosition | null }
export interface ChordEvent { id: number; startSec: number; label: ChordLabel | null; revised: boolean }

const seconds = (frame: number): number => (frame * CQT_HOP) / CQT_SR;
const addTo = (sum: Float32Array, from: ArrayLike<number>, at = 0): void => { for (let i = 0; i < sum.length; i++) sum[i] += from[at + i]; };

interface Open { id: number; state: number; start: number; label: ChordLabel | null }
interface Sample { t: number; values: Float32Array }

/** Sound in, timed chords out. Knows nothing about browsers. */
export class ChordEngine {
  readonly #model: ChordModel;
  readonly #rememberS: number;
  readonly windowS: number;
  readonly #windowFrames: number;
  #prepared = false;                          // the whole song's beats and tuning are known already
  #run = 0;                                   // rises on reset, so late answers can be recognised
  #cqt!: StreamingCqt;
  #chroma!: ChromaStream;
  #printer!: Printer;
  #prints: number[] = [];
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
  #committed = 0;                             // frames before this are settled
  #lastState = 0;
  #recent: number[] = [];                     // settled states, ending at #committed
  #open: Open | null = null;
  #nextId = 1;

  /** `rememberS` is how much of the song tempo, bars and key are judged by, `windowS` how much the model sees at once. */
  constructor(model: ChordModel, rememberS = 600, windowS = WINDOW_S) { this.#model = model; this.#rememberS = rememberS; this.windowS = windowS; this.#windowFrames = Math.ceil((windowS * CQT_SR) / CQT_HOP); this.reset(); }

  /** Latest key, for spelling chords as they are announced. */
  get key(): KeyReading | null { return this.#keys.current; }

  readingAt(sec: number): Reading {
    return { key: this.#keys.at(sec), ...this.#rhythm.readingAt(sec), position: this.#rhythm.positionAt(sec) };
  }
  beatsFrom(sec: number): BeatInBar[] { return this.#rhythm.beatsFrom(sec); }
  /** The sound's fingerprint since the last call. */
  takePrints(): number[] { return this.#prints.splice(0); }
  /** Chords that start before this moment are all known. */
  get knownUntil(): number { return seconds(this.#committed); }
  get tuningCents(): number { return this.#applied; }

  /** Forgets everything, for a new song or after a skip. */
  reset(): void {
    this.#run++;
    this.#cqt = new StreamingCqt(0, this.windowS + 1); this.#chroma = new ChromaStream(CQT_SR); this.#printer = new Printer(CQT_SR, this.#chroma.fftSize); this.#prints = []; this.#bass = new BassReader(CQT_SR);
    this.#steady = new SteadyPeaks(); this.#tuning = new TuningEstimator(); this.#applied = 0; this.#total = 0;
    this.#levels = []; this.#bassHeard = []; this.#chromaHeard = []; this.#rhythm = new RhythmTracker(CQT_SR, this.#rememberS); this.#keys = new KeyTracker(this.#rememberS);
    this.#committed = 0; this.#recent = []; this.#open = null; this.#prepared = false;
  }

  /** For a song that is there from end to end: finds its beats and tuning before any chord is read. The sound itself is pushed after this. */
  prepare(x: Float32Array): void {
    const chroma = new ChromaStream(CQT_SR), steady = new SteadyPeaks();
    for (let at = 0; at < x.length; at += CQT_SR) {
      const part = x.subarray(at, at + CQT_SR);
      this.#rhythm.push(part);
      for (const f of chroma.push(part)) if (f.levelDb >= SILENCE_DB) this.#tuning.push(steady.push(findPeaks(f.mag, CQT_SR, chroma.fftSize)));
    }
    this.#rhythm.update(); this.#retune(); this.#prepared = true;
  }
  /** After the last sound: places the bars with all chords known. */
  conclude(): void { this.#rhythm.update(true); }

  /** Mono sound at 22.05 kHz. */
  push(x: Float32Array): void {
    this.#total += x.length;
    this.#cqt.push(x);
    if (!this.#prepared) this.#rhythm.push(x);
    for (const { t, bass } of this.#bass.push(x)) this.#bassHeard.push({ t, values: bass });
    for (const f of this.#chroma.push(x)) {
      this.#levels.push({ t: f.t, db: f.levelDb });
      this.#prints.push(this.#printer.push(f.mag, f.levelDb));
      if (f.levelDb < SILENCE_DB) continue;
      this.#chromaHeard.push({ t: f.t, values: f.chromaLin });
      if (!this.#prepared) this.#tuning.push(this.#steady.push(findPeaks(f.mag, CQT_SR, this.#chroma.fftSize)));
    }
  }

  /** Reads what has arrived and returns the chords that have become certain. Call it every quarter second. */
  async update(): Promise<ChordEvent[]> {
    const run = this.#run;
    if (!this.#prepared) { this.#retune(); this.#rhythm.update(); }
    const { data, frames, firstFrame } = this.#cqt.window(this.#windowFrames), now = this.#total;
    const limit = Math.floor((now - LOOKAHEAD_S * CQT_SR) / CQT_HOP);
    if (!frames || limit <= this.#committed) return [];
    const heard = await this.#model.run(data, frames);
    if (run !== this.#run) return [];

    const path = this.#decode(heard, firstFrame), out: ChordEvent[] = [], before = this.#open;
    for (let f = Math.max(this.#committed, firstFrame); f < limit; f++) {
      const open = this.#open;
      let state = path[f - firstFrame], end = f;
      while (end - firstFrame < path.length && path[end - firstFrame] === state) end++;
      if (open && end - f < SHORTEST && end - firstFrame < path.length && this.#recent.at(-1) === open.state) state = open.state;   // shorter than any beat
      this.#recent.push(state);
      if (state === open?.state) continue;
      // the first moment of a chord can still carry the last bass note or a 7th: same root, better name
      const settles = open && state && open.label && STATES[splitState(state).chord]?.root === STATES[splitState(open.state).chord]?.root && seconds(f - open.start) < SETTLE_S;
      const start = settles ? open.start : f, label = this.#name(state, start, f, path, firstFrame);
      this.#open = { id: settles ? open.id : this.#nextId++, state, start, label };
      out.push({ id: this.#open.id, startSec: seconds(start), label, revised: Boolean(settles) });
    }
    for (const e of out) if (!e.revised) this.#rhythm.noteChordChange(e.startSec, 1);
    this.#followKey(limit, before ? [{ startSec: seconds(before.start), label: before.label }, ...out] : out);
    this.#committed = limit; this.#lastState = this.#open?.state ?? 0;
    this.#forget();
    return out;
  }

  /** Tells the key tracker what sounded, a quarter second at a time. */
  #followKey(limit: number, sounding: { startSec: number; label: ChordLabel | null }[]): void {
    for (let f = this.#committed; f < limit; f += KEY_FRAMES) {
      const from = seconds(f), to = seconds(Math.min(limit, f + KEY_FRAMES)), pitches = new Float32Array(12);
      for (const r of this.#chromaHeard) if (r.t >= from && r.t < to) addTo(pitches, r.values);
      const top = Math.max(...pitches) || 1;
      this.#keys.push(sounding.findLast((c) => c.startSec < to)?.label ?? null, to - from, pitches.map((v) => (v / top) * (to - from)), from);
    }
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
    const basses = new Float32Array(heard.frames * 12), times = Float64Array.from({ length: heard.frames }, (_, f) => seconds(firstFrame + f));
    let r = 0;
    for (let f = 0; f < heard.frames; f++) {
      while (r + 1 < this.#bassHeard.length && Math.abs(this.#bassHeard[r + 1].t - times[f]) <= Math.abs(this.#bassHeard[r].t - times[f])) r++;
      for (let b = 0; b < 12; b++) basses[f * 12 + b] = Math.log(heard.bass[f * 13 + 1 + b] + 1e-3) + DECODE.reader * (this.#bassHeard[r]?.values[b] ?? 0);
    }
    const settled = firstFrame - (this.#committed - this.#recent.length);
    return decodeChords(scores, basses, changeCosts(times, this.#rhythm.beats), firstFrame < this.#committed ? this.#recent[settled] : this.#committed ? this.#lastState : undefined);
  }

  /** Names a chord that starts at `start` and is in `state` at frame `f`, from everything heard of it so far. */
  #name(state: number, start: number, f: number, path: Int32Array, firstFrame: number): ChordLabel | null {
    const { chord, bass } = splitState(state), s = STATES[chord], chroma = new Float32Array(12);
    if (!s) return null;
    let end = f;
    while (end - firstFrame < path.length && path[end - firstFrame] === state) end++;
    for (const r of this.#chromaHeard) if (r.t >= seconds(start) && r.t < seconds(end)) addTo(chroma, r.values);
    return renameByBass({ root: s.root, quality: refineFlatFive(s.quality, s.root, chroma), bass });
  }

  /** Keeps only what the next window can still need. */
  #forget(): void {
    if (this.#recent.length > this.#windowFrames + 8) this.#recent = this.#recent.slice(-this.#windowFrames - 8);
    const old = seconds(this.#committed) - this.windowS - 1;
    const keep = (r: { t: number }): boolean => r.t >= old;
    this.#levels = this.#levels.filter(keep); this.#bassHeard = this.#bassHeard.filter(keep); this.#chromaHeard = this.#chromaHeard.filter(keep);
  }
}
