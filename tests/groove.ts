// Synthetic band with known beats: kick on the first beat, snare in between, hi-hat on every half, bass and a chord per bar
import { random } from './fixtures.ts';
import { chord, note, SR } from './synth.ts';

export interface BarSpec { beats: number; unit?: 4 | 8 }
export interface Groove { audio: Float32Array; beats: number[]; downbeats: number[]; bars: BarSpec[]; changes: number[] }
/** `bpm` counts quarter notes (dotted quarters in 6/8, 9/8 and 12/8) and may depend on time. */
export function groove(bars: BarSpec[], bpm: number | ((sec: number) => number), { sameChord = false, pickup = 0, drums = true, start = 0.2 } = {}): Groove {
  const at = typeof bpm === 'number' ? () => bpm : bpm, beats: number[] = [], downbeats: number[] = [], changes: number[] = [];
  const events: { t: number; kind: 'kick' | 'snare' | 'hat' | 'accent' }[] = [], harmony: { t: number; bar: number }[] = [];
  const compound = (b: BarSpec) => b.unit === 8 && b.beats % 3 === 0 && b.beats > 3;
  let t = start;
  const beat = (kinds: ('kick' | 'snare' | 'accent')[], split: number, seconds: number) => {
    beats.push(t); kinds.forEach((kind) => events.push({ t, kind }));
    for (let k = 0; k < split; k++) events.push({ t: t + (k * seconds) / split, kind: 'hat' });
    t += seconds;
  };
  for (let i = 0; i < pickup; i++) beat(['snare'], 2, 60 / at(t));
  bars.forEach((b, n) => {
    downbeats.push(t); if (!sameChord || n === 0) { harmony.push({ t, bar: n }); changes.push(t); }
    const pulses = compound(b) ? b.beats / 3 : b.beats, each = () => (b.unit === 8 && !compound(b) ? 30 : 60) / at(t);
    for (let i = 0; i < pulses; i++) beat(i === 0 ? ['kick', 'accent'] : i % 2 === 1 ? ['snare'] : ['kick'], compound(b) ? 3 : b.unit === 8 ? 1 : 2, each());
  });
  const audio = new Float32Array(Math.ceil((t + 0.3) * SR)), r = random(5);
  const add = (x: Float32Array, sec: number, gain = 1) => { const from = Math.round(sec * SR); for (let i = 0; i < x.length && from + i < audio.length; i++) audio[from + i] += gain * x[i]; };
  const hit = (seconds: number, f: (i: number) => number) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => f(i));
  if (drums) for (const e of events) {
    if (e.kind === 'kick') add(hit(0.15, (i) => 0.35 * Math.exp(-i / (0.04 * SR)) * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-i / (0.01 * SR))) * i / SR)), e.t);
    else if (e.kind === 'snare') add(hit(0.12, (i) => 0.18 * Math.exp(-i / (0.03 * SR)) * r()), e.t);
    else if (e.kind === 'accent') add(hit(0.5, (i) => 0.05 * Math.exp(-i / (0.15 * SR)) * r()), e.t);
    else add(hit(0.03, (i) => 0.05 * Math.exp(-i / (0.006 * SR)) * r()), e.t);
  }
  const progression = [[36, 60, 64, 67], [41, 57, 60, 65], [43, 59, 62, 67], [33, 57, 60, 64]];
  harmony.forEach((h, i) => {
    const seconds = (harmony[i + 1]?.t ?? t) - h.t, [bass, ...notes] = progression[i % 4];
    add(chord(notes, seconds, { amp: 0.03, decay: 4 }), h.t);
    for (const b of beats.filter((v) => v >= h.t - 1e-6 && v < h.t + seconds - 1e-6)) add(note(bass, 0.25, { amp: 0.1, decay: 0.4 }), b);
  });
  return { audio, beats, downbeats, bars, changes };
}
