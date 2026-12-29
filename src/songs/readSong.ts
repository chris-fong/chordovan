import { scoreFrames, STATES } from '../analysis/chordSpace.ts';
import { ChromaStream } from '../analysis/chroma.ts';
import { CQT_BINS, CQT_HOP, CQT_SR, StreamingCqt } from '../analysis/cqt.ts';
import { changeCosts, decodeChords, splitState } from '../analysis/decode.ts';
import { type ChordEvent, SILENCE_DB } from '../analysis/engine.ts';
import { extend, type Heard, hear, nothing, triadOf } from '../analysis/extensions.ts';
import { Printer } from '../analysis/fingerprint.ts';
import { KeyTracker } from '../analysis/keyTracker.ts';
import { simple } from '../analysis/names.ts';
import { findPeaks, SteadyPeaks } from '../analysis/peaks.ts';
import { quantize } from '../analysis/quantize.ts';
import { blend, findTwins, type Twin } from '../analysis/repeats.ts';
import { type BeatInBar, RhythmTracker } from '../analysis/rhythm.ts';
import { settleBass } from '../analysis/settleBass.ts';
import { type Look, trustSlow } from '../analysis/slowLook.ts';
import { BassMeter } from '../analysis/bassMeter.ts';
import { renameByBass } from '../analysis/slash.ts';
import { climbs, type HeardBass, leadsUp, stepsDown, thirdInBass } from '../analysis/thirdBass.ts';
import { augmentedFrom, fifthIsRaised, hintsAugmented, hintsMinor, turnsEleventh, turnsMinor } from '../analysis/chordTurns.ts';
import { TuningEstimator } from '../analysis/tuning.ts';
import type { ChordLabel, Quality } from '../analysis/types.ts';
import { type ChordModel, HEADS, type ModelFrames } from '../model/models.ts';
import { listenSlowly } from './listenSlowly.ts';
import { type Piece, readingsOf } from './songMap.ts';

/** How much the model looks at in one go, how far apart the looks are, and what it needs to know of the sound after a chord. */
const WINDOW_S = 10, AHEAD_S = 1.2;
export const LOOK_EVERY_S = 6.8;
const KEY_NEAR_S = 1.2, KEY_STEP_S = 0.25, SHORTEST_S = 0.25, FIRST_PART = 0.25;
const frameOf = (sec: number): number => Math.round((sec * CQT_SR) / CQT_HOP), secondsOf = (frame: number): number => (frame * CQT_HOP) / CQT_SR;
const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

interface Sound { t: number; chroma: Float32Array; quiet: boolean }

/**
 * Reads a whole song at once, far faster than it plays. Beats and tuning come first, then what the model hears, then the
 * chords. Where a verse or chorus returns, its rounds correct one another. Bars, key and time signature come last, judged by
 * everything. `x` is mono sound at 22.05 kHz. `on` hears how far it is, 0 to 1.
 *
 * With `early` the song is ready to be shown when that is called; then everything is heard once more at half speed, where
 * short chords come out better, and what is returned is the corrected song. `on` keeps being called, always with 1.
 */
export async function readSong(model: ChordModel, x: Float32Array, on: (share: number) => void = () => {}, early?: (first: Piece) => void): Promise<Piece> {
  const length = x.length / CQT_SR, frames = Math.floor(x.length / CQT_HOP), rhythm = new RhythmTracker(CQT_SR, length + 10), tuning = new TuningEstimator();
  // sound: beats, tuning, pitches, fingerprints
  const first = new ChromaStream(CQT_SR), steady = new SteadyPeaks();
  for (let at = 0; at < x.length; at += CQT_SR) {
    const part = x.subarray(at, at + CQT_SR);
    rhythm.push(part);
    for (const f of first.push(part)) if (f.levelDb >= SILENCE_DB) tuning.push(steady.push(findPeaks(f.mag, CQT_SR, first.fftSize)));
    if (at % (20 * CQT_SR) === 0) { on((FIRST_PART * at) / x.length); await rest(); }
  }
  rhythm.update(true);
  const cents = tuning.cents ?? 0, meter = new BassMeter(x, cents), cqt = new StreamingCqt(cents, WINDOW_S + 1), chroma = new ChromaStream(CQT_SR, cents), printer = new Printer(CQT_SR, chroma.fftSize), prints: number[] = [], sounds: Sound[] = [];

  // what the model hears, look after look; a little silence at the end lets the last chord settle
  let heard = { frames, ...Object.fromEntries(Object.entries(HEADS).map(([h, w]) => [h, new Float32Array(frames * w)])) } as unknown as ModelFrames, heads = Object.keys(HEADS) as (keyof typeof HEADS)[];
  const all = new Float32Array(x.length + Math.ceil(2 * AHEAD_S * CQT_SR)); all.set(x);
  const rows = early ? new Float32Array(frames * CQT_BINS) : null;                 // kept for the second look
  const step = Math.floor(LOOK_EVERY_S * CQT_SR), most = Math.ceil((WINDOW_S * CQT_SR) / CQT_HOP);
  for (let at = 0, done = 0; at < all.length; at += step) {
    const part = all.subarray(at, at + step);
    cqt.push(part);
    for (const f of chroma.push(part)) { prints.push(printer.push(f.mag, f.levelDb)); sounds.push({ t: f.t, chroma: f.chromaLin, quiet: f.levelDb < SILENCE_DB }); }
    const w = cqt.window(most), m = await model.run(w.data, w.frames), to = at + step >= all.length ? frames : Math.min(frames, Math.floor((at + step - AHEAD_S * CQT_SR) / CQT_HOP));
    for (const h of heads) heard[h].set(m[h].subarray(Math.max(done, w.firstFrame) * HEADS[h] - w.firstFrame * HEADS[h], (to - w.firstFrame) * HEADS[h]), Math.max(done, w.firstFrame) * HEADS[h]);
    rows?.set(w.data.subarray((Math.max(done, w.firstFrame) - w.firstFrame) * CQT_BINS, (to - w.firstFrame) * CQT_BINS), Math.max(done, w.firstFrame) * CQT_BINS);
    done = to;
    on(FIRST_PART + (0.95 - FIRST_PART) * Math.min(1, (at + step) / all.length)); await rest();
  }

  const times = Float64Array.from({ length: frames }, (_, f) => secondsOf(f)), k = STATES.length, quiet = new Uint8Array(frames);
  for (let f = 0, s = 0; f < frames; f++) { while (s + 1 < sounds.length && Math.abs(sounds[s + 1].t - times[f]) <= Math.abs(sounds[s].t - times[f])) s++; quiet[f] = +!!sounds[s]?.quiet; }
  const { scores, basses } = logs(heard, quiet);
  // a first reading, good enough for the bars; then again with every round of a verse or chorus put together
  const beats = rhythm.beats, spans = beats.map((t, i): [number, number] => [frameOf(t), Math.min(frames, frameOf(beats[i + 1] ?? t + (t - (beats[i - 1] ?? t - 0.5))))]), costs = changeCosts(times, beats);
  const alone = decodeChords(scores, basses, costs);
  for (const p of runs(alone)) if (p.state) rhythm.noteChordChange(secondsOf(p.from), 1);
  rhythm.update(true);
  const bars = rhythm.beatsFrom(0), twins = findTwins(spans, heard, usual(bars)), together = (l: { scores: Float32Array; basses: Float32Array }): Look => { const all = { scores: blend(l.scores, k, spans, twins), basses: blend(l.basses, 12, spans, twins) }; return { ...all, path: decodeChords(all.scores, all.basses, costs) }; };
  const look = together({ scores, basses });
  if (!early) { on(1); return written(look.path); }
  early(written(look.path)); on(1); await rest();

  // the second look, at half speed, corrects the first where it can be trusted
  const slowly = await listenSlowly(model, rows!, frames, () => { on(1); return rest(); }), slow = together(logs(slowly, quiet)), better = trustSlow(spans, look, slow);
  heard = { ...heard }; for (const h of heads) heard[h] = heard[h].slice();
  better.forEach((yes, i) => {
    if (!yes) return;
    const [a, z] = spans[i];
    look.scores.set(slow.scores.subarray(a * k, z * k), a * k); look.basses.set(slow.basses.subarray(a * 12, z * 12), a * 12);
    for (const h of heads) heard[h].set(slowly[h].subarray(a * HEADS[h], z * HEADS[h]), a * HEADS[h]);
  });
  on(1);
  return written(decodeChords(look.scores, look.basses, costs));

  /** The song as it is shown, from the path through its chords. */
  function written(path: Int32Array): Piece {
    const plain = triads(path);
    const beatsWithin = (from: number, to: number): number[] => beats.flatMap((t, k) => { const z = beats[k + 1] ?? length; return Math.min(z, to) - Math.max(t, from) > (z - t) / 2 ? [k] : []; });
    const under: HeardBass = { bass: heard.bass, spans, twins, louder: (a, b, from, to) => meter.louder(a, b, secondsOf(from), secondsOf(to)) };
    const settled = settleBass(plain, Infinity).filter((c) => c.startSec < length), named = settled.map((c, i) => ({ ...c, label: c.label && full(c.label, c.startSec, settled[i + 1]?.startSec ?? length, { heard, sounds, spans, twins, under }) }))
      .flatMap((c, i) => {
        const l = c.label, next = settled[i + 1];
        if (!l || l.bass !== l.root || !isMajor(l.quality)) return [c];
        // the bass may move under a chord that stays: E, E/D; or B7, B7/D sharp when Em comes next
        const a = frameOf(c.startSec), z = frameOf(next?.startSec ?? length), up = next?.label?.root === (l.root + 5) % 12 ? leadsUp(l.root, a, z, under) : null;
        const top = up === null ? climbs(l.root, a, z, under) : null, down = up === null && top === null ? stepsDown(l.root, a, z, under) : null;
        // E, F#m7(sus4), E/G#: over the second the notes of E are the seventh, the fourth and the fifth of that chord, and it has no third
        if (top !== null) return [c, { ...c, startSec: secondsOf(top.second), label: { root: (l.root + 2) % 12, quality: 'm7sus4' as const, bass: (l.root + 2) % 12 } }, { ...c, startSec: secondsOf(top.last), label: top.third ? { root: l.root, quality: 'maj' as const, bass: (l.root + 4) % 12 } : l }];
        if (up !== null) return [c, { ...c, startSec: secondsOf(up), label: { ...l, bass: (l.root + 4) % 12 } }];
        return down === null ? [c] : [c, { ...c, startSec: secondsOf(down), label: { root: l.root, quality: 'maj' as const, bass: (l.root + 10) % 12 } }];
      })
      .flatMap((c, i, l) => {
        // D, Dm, A: the chord turns minor on its way home. A, A11, D: it leans on the next one
        const next = l[i + 1]?.label;
        if (!c.label || !next || c.label.bass !== c.label.root || simple(c.label.quality) !== 'maj' || ![5, 7].includes((next.root - c.label.root + 12) % 12)) return [c];
        const own = beatsWithin(c.startSec, l[i + 1].startSec);
        const at = own.map((k): [number, number] => [beats[k], beats[k + 1] ?? length]);
        // C#+, F#m: the chord strains upwards with a raised fifth
        if (next.root === (c.label.root + 5) % 12 && fifthIsRaised(x, 0, c.label.root, at, cents) && hintsAugmented(c.label.root, own, { triad: heard.triad, spans, twins })) return [{ ...c, label: { ...c.label, quality: 'aug' as const } }];
        if (next.root === (c.label.root + 5) % 12) { const eleventh = turnsEleventh(x, 0, c.label.root, at, cents); return eleventh === null ? [c] : [c, { ...c, startSec: at[eleventh][0], label: { root: c.label.root, quality: '11' as const, bass: c.label.root } }]; }
        const turn = turnsMinor(x, 0, c.label.root, at, cents);
        return turn === null || !hintsMinor(c.label.root, own.slice(turn), { triad: heard.triad, spans, twins }) ? [c] : [c, { ...c, startSec: beats[own[turn]], label: { root: c.label.root, quality: 'min' as const, bass: c.label.root } }];
      })
      .map((c, i, l) => {
        // A/C#, C#+: the second begins where the E of the first has gone up to F
        const was = l[i - 1], r = c.label?.root ?? -1;
        if (c.label?.quality !== 'aug' || was?.label?.bass !== r || was.label.root !== (r + 8) % 12) return c;
        const own = beatsWithin(was.startSec, c.startSec), k = augmentedFrom(x, 0, r, own.map((b) => [beats[b], beats[b + 1] ?? length]), cents);
        return k < own.length ? { ...c, startSec: beats[own[k]] } : c;
      });
    const chords = quantize(named, bars).filter((c, i, l) => JSON.stringify(c.label) !== JSON.stringify(l[i - 1]?.label ?? 0)).map(({ startSec, label }) => ({ startSec, label }));

    const keys = new KeyTracker(length + 10);
    for (let t = 0, s = 0; t < length; t += KEY_STEP_S) {
      const pitches = new Float32Array(12);
      for (; s < sounds.length && sounds[s].t < t + KEY_STEP_S; s++) if (!sounds[s].quiet) for (let i = 0; i < 12; i++) pitches[i] += sounds[s].chroma[i];
      const top = Math.max(...pitches) || 1; keys.push(chords.findLast((c) => c.startSec < t + KEY_STEP_S)?.label ?? null, KEY_STEP_S, pitches.map((v) => (v / top) * KEY_STEP_S), t);
    }
    const shown = bars.filter((b) => b.t < length), readings = readingsOf({ beatsFrom: (sec) => rhythm.beatsFrom(sec), readingAt: (sec) => ({ key: keys.at(sec), ...rhythm.readingAt(sec) }) }, 0, length).map((r) => ({ ...r }));
    // a new key starts with a bar: move the change to the nearest beat 1
    for (let i = 1; i < readings.length; i++) {
      const r = readings[i], was = readings[i - 1]; if (JSON.stringify(r.key) === JSON.stringify(was.key) || r.bpm !== was.bpm || r.meter !== was.meter) continue;
      const near = shown.filter((b) => b.at === 0 && Math.abs(b.t - r.t) < KEY_NEAR_S).sort((a, b) => Math.abs(a.t - r.t) - Math.abs(b.t - r.t))[0];
      if (near && near.t > was.t && near.t < (readings[i + 1]?.t ?? length)) r.t = near.t;
    }
    // before the first beat and the first sure key, what the song turns out to be in
    for (const part of ['key', 'bpm', 'meter'] as const) { const v = readings.find((r) => r[part] !== null)?.[part] ?? null; for (const r of readings) { if (r[part] !== null) break; Object.assign(r, { [part]: v }); } }
    return { from: 0, to: length, prints: Uint32Array.from(prints), chords, beats: shown, readings };
  }
}

/** Log scores of what the model heard. Silence has no chord. */
function logs(heard: ModelFrames, quiet: Uint8Array): { scores: Float32Array; basses: Float32Array } {
  const scores = scoreFrames(heard), basses = new Float32Array(heard.frames * 12), k = STATES.length;
  for (let f = 0; f < heard.frames; f++) {
    if (quiet[f]) { scores.fill(-50, f * k, (f + 1) * k); scores[f * k] = 0; }
    for (let b = 0; b < 12; b++) basses[f * 12 + b] = Math.log(heard.bass[f * 13 + 1 + b] + 1e-3);
  }
  return { scores, basses };
}

/** Stretches of one state. */
function runs(path: Int32Array): { state: number; from: number }[] { const out: { state: number; from: number }[] = []; for (let f = 0; f < path.length; f++) if (path[f] !== out.at(-1)?.state) out.push({ state: path[f], from: f }); return out; }

/** Chords as triads over their bass: what is added to them is decided later, by the whole chord. A flash of another chord is left out. */
function triads(path: Int32Array): ChordEvent[] {
  const out: ChordEvent[] = [];
  const list = runs(path);
  list.forEach(({ state, from }, i) => {
    const { chord, bass } = splitState(state), s = STATES[chord], label = s && { root: s.root, quality: triadOf(s.quality), bass }, last = out.at(-1), lasts = secondsOf((list[i + 1]?.from ?? path.length) - from);
    if (last && (JSON.stringify(last.label) === JSON.stringify(label) || lasts < SHORTEST_S)) return;
    out.push({ id: out.length + 1, startSec: secondsOf(from), label, revised: false });
  });
  return out;
}

/** The count of beats most of the song is in. */
function usual(bars: BeatInBar[]): number {
  const n = new Map<number, number>();
  for (const b of bars) if (b.at === 0) { const count = b.unit === 8 && b.beats % 3 === 0 ? b.beats / 3 : b.beats; n.set(count, (n.get(count) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4;
}

/** The chords whose bass often is another of their notes: E, E7, and E with a ninth. */
const isMajor = (q: Quality): boolean => q === 'maj' || q === 'add9' || q === '7';

/** Names a chord in full from all that was heard of it, in this round and in its twins. */
function full(label: ChordLabel, from: number, to: number, { heard, sounds, spans, twins, under }: { heard: ModelFrames; sounds: Sound[]; spans: [number, number][]; twins: Twin[][]; under: HeardBass }): ChordLabel {
  const h: Heard = nothing(), a = frameOf(from), z = Math.min(heard.frames, Math.max(a + 1, frameOf(to)));
  const add = (p: number, q: number, weight: number): void => {
    for (let f = p; f < q; f++) hear(h, heard, f, weight);
    const c = new Float64Array(12), s = secondsOf(p), e = secondsOf(q);
    for (const v of sounds) if (v.t >= s && v.t < e) for (let i = 0; i < 12; i++) c[i] += v.chroma[i];
    const size = Math.hypot(...c) || 1; for (let i = 0; i < 12; i++) h.chroma[i] += (weight * (q - p) * c[i]) / size;
  };
  add(a, z, 1);
  spans.forEach(([b, y], i) => { const p = Math.max(a, b), q = Math.min(z, y); if (q - p > (y - b) / 2) for (const t of twins[i]) add(...spans[t.beat], t.weight); });
  const quality = extend(triadOf(label.quality), label.root, h);
  const bass = isMajor(quality) && label.bass === label.root && thirdInBass(label.root, a, z, under) ? (label.root + 4) % 12 : label.bass;
  return renameByBass({ ...label, quality, bass });
}
