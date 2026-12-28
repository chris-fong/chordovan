import { expect, test } from 'vitest';
import { random } from '../fixtures.ts';
import { fitTempo, pollTempo, runTempo, TempoLock, tempoSections } from '../../src/analysis/tempo.ts';

const RATE = 100;
/** A curve with a hit on every beat, some weaker hits between, and a noisy floor. `bpm` 0 is a stretch without beats. */
function curve(parts: { sec: number; bpm: number; shake?: number }[], { half = 0.4, seed = 3, floor = 0.08 } = {}) {
  const n = Math.round(parts.reduce((a, p) => a + p.sec, 0) * RATE), out = new Float32Array(n), r = random(seed), beats: number[] = [];
  for (let i = 0; i < n; i++) out[i] = floor * Math.abs(r());
  let from = 0;
  for (const p of parts) {
    const step = 60 / p.bpm;
    if (p.bpm) for (let k = 0, t = from + 0.1; t < from + p.sec - 0.05; k++, t += step) {
      const at = t + (p.shake ?? 0) * r(); beats.push(at);
      for (const [sec, amp] of [[at, k % 2 ? 0.8 : 1], [at + step / 2, half]]) for (let d = -1; d <= 1; d++) { const i = Math.round(sec * RATE) + d; if (i >= 0 && i < n) out[i] = Math.max(out[i], amp * (d ? 0.5 : 1)); }
    }
    from += p.sec;
  }
  return { s: out, beats };
}
const lock = (s: Float32Array) => { const l = new TempoLock(RATE); l.push(s); return { beats: l.beats() }; }, bpms = (s: Float32Array) => tempoSections(lock(s).beats.map((f) => f / RATE)).map((q) => Math.round(q.bpm));

test('the poll puts the song\'s tempo first', () => {
  const votes = pollTempo(curve([{ sec: 60, bpm: 92 }]).s, RATE), top = votes.reduce((a, b) => (b.share > a.share ? b : a));
  expect(Math.min(...[1, 2, 0.5].map((m) => Math.abs(top.bpm / (92 * m) - 1)))).toBeLessThan(0.03);
});
test.each([72, 92, 120, 153])('%i BPM with loose playing is one tempo, start to end', (bpm) => {
  const { s, beats } = curve([{ sec: 90, bpm, shake: 0.012 }]), sections = bpms(s); expect(sections.length).toBe(1);
  expect(Math.min(...[1, 2, 0.5].map((m) => Math.abs(sections[0] / (bpm * m) - 1)))).toBeLessThan(0.01);
  const found = lock(s).beats.map((f) => f / RATE); if (Math.abs(sections[0] / bpm - 1) < 0.01) expect(beats.filter((b) => found.some((f) => Math.abs(f - b) < 0.04)).length / beats.length).toBeGreaterThan(0.95);
});
test('a stretch the drums leave does not lose the tempo', () => {
  const a = curve([{ sec: 30, bpm: 120 }]).s, quiet = curve([{ sec: 12, bpm: 0 }]).s, x = new Float32Array(a.length * 2 + quiet.length); x.set(a); x.set(quiet, a.length); x.set(a, a.length + quiet.length);
  expect(bpms(x)).toEqual([120]);
});
test('a few bars that fit another tempo do not change it', () => expect(bpms(curve([{ sec: 30, bpm: 120 }, { sec: 2, bpm: 160 }, { sec: 30, bpm: 120 }]).s)).toEqual([120]));
test('a real change is found, where it happens', () => {
  const { s } = curve([{ sec: 40, bpm: 120 }, { sec: 60, bpm: 153 }]), sections = tempoSections(lock(s).beats.map((f) => f / RATE));
  expect(sections.map((q) => Math.round(q.bpm))).toEqual([120, 153]); expect(Math.abs(sections[1].from - 40)).toBeLessThan(1.5);
});
test('no beat, no tempo', () => { expect(lock(curve([{ sec: 40, bpm: 0 }]).s).beats).toEqual([]); expect(lock(new Float32Array(4000)).beats).toEqual([]); expect(lock(new Float32Array(0)).beats).toEqual([]); });
test('sections: small swings are one tempo, a steady speed-up is followed in steps', () => {
  const times = (at: (t: number) => number) => { const out = [0]; while (out.at(-1)! < 60) out.push(out.at(-1)! + 60 / at(out.at(-1)!)); return out; };
  expect(tempoSections(times((t) => 153 + 2 * Math.sin(t))).length).toBe(1);
  const ramp = tempoSections(times((t) => Math.min(130, 100 + t))); expect(ramp.length).toBeGreaterThan(1); for (const q of ramp) { const mid = (q.from + q.to) / 2; expect(Math.abs(q.bpm / Math.min(130, 100 + mid) - 1)).toBeLessThan(0.04); }
  expect(tempoSections([])).toEqual([]); expect(tempoSections([1, 1.5])).toEqual([]);
});
test('hearing it bit by bit ends the same as hearing it at once, and only so much is remembered', () => {
  const { s } = curve([{ sec: 40, bpm: 120 }, { sec: 40, bpm: 153 }]), bit = new TempoLock(RATE);
  for (let i = 0; i < s.length; i += 25) { bit.push(s.subarray(i, i + 25)); bit.beats(); }
  const a = tempoSections(bit.beats().map((f) => f / RATE)), b = tempoSections(lock(s).beats.map((f) => f / RATE));
  expect(a.map((q) => Math.round(q.bpm))).toEqual(b.map((q) => Math.round(q.bpm)));
  const short = new TempoLock(RATE, 40); for (let i = 0; i < s.length; i += 25) { short.push(s.subarray(i, i + 25)); short.beats(); }
  expect(short.dropped).toBeGreaterThan(0); const late = short.beats(); expect(late[0]).toBeGreaterThanOrEqual(short.dropped); expect(late.at(-1)!).toBeGreaterThan(s.length - 100);
  expect(Math.round(tempoSections(late.map((f) => f / RATE)).at(-1)!.bpm)).toBe(153);
});
test('a tempo is fitted through every beat, with an honest margin', () => {
  const r = random(8), at = (n: number, bpm: number, shake: number) => Array.from({ length: n }, (_, i) => 3 + (i * 60) / bpm + shake * r());
  const long = fitTempo([at(200, 160, 0.02)])!; expect(Math.abs(long.bpm - 160)).toBeLessThan(0.1); expect(long.margin).toBeLessThan(0.15);
  const short = fitTempo([at(10, 160, 0.02)])!; expect(short.margin).toBeGreaterThan(0.2); expect(Math.abs(short.bpm - 160)).toBeLessThan(5 * short.margin);
  const odd = at(60, 120, 0.005); odd[30] += 0.12; expect(Math.abs(fitTempo([odd])!.bpm - 120)).toBeLessThan(0.1); expect(fitTempo([[1, 2]])).toBeNull(); expect(fitTempo([])).toBeNull();
  const slip = at(130, 160, 0.01).map((t, i) => (i > 60 ? t + 0.13 : t)); expect(Math.abs(fitTempo([slip])!.bpm - 160)).toBeLessThan(0.15);
});
test('running a tempo over the song: the right one fits best, between the steps of the clock too', () => {
  for (const bpm of [160, 153, 97.5]) { const { s } = curve([{ sec: 40, bpm, shake: 0.012 }]), run = runTempo(s, RATE, 0, s.length, bpm * 1.018); expect(Math.abs(run.bpm - bpm), `${bpm}: ${run.bpm}`).toBeLessThan(0.3); }
});
test('through a soft passage the beats stay on the grid', () => {
  const { s, beats } = curve([{ sec: 60, bpm: 160, shake: 0.008 }], { half: 0.5 }), r = random(12); for (let i = 1500; i < 3500; i++) s[i] = 0.12 * s[i] + 0.5 * Math.abs(r());
  const found = lock(s).beats.map((f) => f / RATE), soft = beats.filter((b) => b > 16 && b < 34), near = soft.filter((b) => found.some((f) => Math.abs(f - b) < 0.05));
  expect(near.length / soft.length).toBeGreaterThan(0.95); expect(Math.abs(fitTempo([found])!.bpm - 160)).toBeLessThan(0.3);
});
test('players who drift are still followed', () => {
  const at = (t: number) => 120 * (1 + 0.025 * Math.sin(t / 6)), times: number[] = [0.1]; while (times.at(-1)! < 60) times.push(times.at(-1)! + 60 / at(times.at(-1)!));
  const s = new Float32Array(6100).fill(0.05); for (const t of times) for (let d = -1; d <= 1; d++) s[Math.round(t * RATE) + d] = d ? 0.5 : 1;
  const found = lock(s).beats.map((f) => f / RATE); expect(times.filter((b) => found.some((f) => Math.abs(f - b) < 0.05)).length / times.length).toBeGreaterThan(0.95);
});
