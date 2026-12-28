import { expect, test } from 'vitest';
import { random } from '../fixtures.ts';
import { pollTempo, TempoLock, tempoSections } from '../../src/analysis/tempo.ts';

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
