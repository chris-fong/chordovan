import { describe, expect, test } from 'vitest';
import { type Meter, RhythmTracker } from '../../src/analysis/rhythm.ts';
import { type BarSpec, type Groove, groove } from '../groove.ts';
import { chord, noise, SR } from '../synth.ts';

const STEP = SR / 4, bars = (n: number, beats: number, unit: 4 | 8 = 4): BarSpec[] => Array(n).fill({ beats, unit });
interface Reading { now: number; bpm: number | null; meter: string | null }
const text = (m: Meter | null) => m && `${m.beats}/${m.unit}`;
/** Plays a groove as the extension would, chords announced 1.3 s late, and notes what the tracker says every quarter second. */
function listen(g: Groove, each?: (r: RhythmTracker, now: number) => void): { r: RhythmTracker; log: Reading[] } {
  const r = new RhythmTracker(SR), log: Reading[] = []; let c = 0;
  for (let at = 0; at + STEP <= g.audio.length; at += STEP) {
    r.push(g.audio.subarray(at, at + STEP)); const now = (at + STEP) / SR;
    while (c < g.changes.length && g.changes[c] + 1.3 <= now) r.noteChordChange(g.changes[c++], 1);
    r.update(); log.push({ now, bpm: r.bpm, meter: text(r.meter) }); each?.(r, now);
  }
  return { r, log };
}
/** Share of true beats that the tracker, asked 2.5 s later, puts within `ms` of a whole beat. */
function hits(g: Groove, ms: number, from = 6): number {
  let ok = 0, n = 0, next = 0;
  listen(g, (r, now) => { for (; next < g.beats.length && g.beats[next] + 2.5 <= now; next++) if (g.beats[next] >= from) { n++; ok += +r.beats.some((b) => Math.abs(b - g.beats[next]) <= ms / 1000); } });
  return ok / n;
}

describe('tempo', () => {
  test.each([60, 92, 120, 180])('%i BPM shows within 15 s, and nothing else is ever shown', (bpm) => {
    const { log } = listen(groove(bars(Math.ceil((22 * bpm) / 240), 4), bpm));
    expect(new Set(log.filter((l) => l.bpm !== null).map((l) => l.bpm))).toEqual(new Set([bpm])); for (const l of log.filter((q) => q.now > 15)) expect(l.bpm, `${l.now} s`).toBe(bpm);
  });
  test('follows a speed-up from 100 to 130', () => expect(hits(groove(bars(16, 4), (t) => Math.min(130, 100 + t)), 70)).toBeGreaterThanOrEqual(0.95));
  test('follows a tempo that swings by 8%', () => expect(hits(groove(bars(16, 4), (t) => 110 * (1 + 0.08 * Math.sin((2 * Math.PI * t) / 10))), 70)).toBeGreaterThanOrEqual(0.9));
  test('recovers from a jump, and shows no wrong number on the way', () => {
    const g = groove(bars(24, 4), (t) => (t < 20 ? 90 : 140)), jump = g.beats.find((b, i) => g.beats[i + 1] - b < 0.5)!, { log } = listen(g);
    for (const l of log.filter((q) => q.now > jump + 14)) expect(l.bpm, `${l.now} s`).toBe(140);
    expect([...new Set(log.map((l) => l.bpm))].filter((v) => v !== null)).toEqual([90, 140]); expect(log.filter((l) => l.now > jump + 6 && l.bpm === 90)).toEqual([]);
  });
  test('a held pad and silence have no beat', () => {
    const pad = chord([48, 60, 64, 67], 12, { decay: 1000, harmonics: 4 });
    for (const audio of [pad, new Float32Array(SR * 8)]) { const { r } = listen({ audio, beats: [], downbeats: [], bars: [], changes: [] }); expect(r.bpm).toBeNull(); expect(r.meter).toBeNull(); expect(r.positionAt(5)).toBeNull(); }
  });
  test('steady hiss has no beat', () => { const { r } = listen({ audio: noise(12, 0.1), beats: [], downbeats: [], bars: [], changes: [] }); expect(r.bpm).toBeNull(); });
});

test('the number shown is the exact one, from first to last', () => {
  for (const bpm of [80, 97, 128, 160]) {
    const said = new Set<number>(), g = groove(bars(14, 4), (t) => bpm * (1 + 0.012 * Math.sin(5 * t)));
    listen(g, (k, now) => { const v = k.readingAt(now - 4).bpm; if (v !== null) said.add(Math.round(v)); }); expect([...said], `${bpm}`).toEqual([bpm]);
  }
});
describe('time signature', () => {
  test.each<[string, number, 4 | 8, number]>([['4/4', 4, 4, 100], ['3/4', 3, 4, 120], ['5/4', 5, 4, 120], ['7/4', 7, 4, 140], ['6/8', 6, 8, 70], ['9/8', 9, 8, 66], ['12/8', 12, 8, 66], ['7/8', 7, 8, 105]])('%s is found within 4 bars and kept', (name, beats, unit, bpm) => {
    const g = groove(bars(12, beats, unit), bpm), { log } = listen(g), from = Math.max(g.downbeats[4], 6) + 1.8;
    const wrong = log.filter((l) => l.now >= from && l.now < g.beats.at(-1)! && l.meter !== name);
    expect(wrong.map((l) => `${l.now}: ${l.meter}`)).toEqual([]);
  });
  test('4/4 to 3/4 shows within 3 bars, without flicker', () => {
    const g = groove([...bars(8, 4), ...bars(10, 3)], 120), { log } = listen(g), change = g.downbeats[8];
    const after = log.filter((l) => l.now > change + 3 * 1.5 + 1.8); expect(after.every((l) => l.meter === '3/4'), after.map((l) => l.meter).join(' ')).toBe(true);
    const names = log.filter((l) => l.now > 8).map((l) => l.meter); expect(names.filter((m, i) => i > 0 && m !== names[i - 1]).length).toBeLessThanOrEqual(2);
  });
  test('the panel never flashes a signature or wobbles the tempo', () => {
    const said: string[] = [], g = groove([...bars(16, 4), ...bars(6, 7), ...bars(12, 4)], (t) => 150 * (1 + 0.012 * Math.sin(t * 1.7)));
    listen(g, (r, now) => { const { bpm, meter } = r.readingAt(now - 4); if (bpm && meter) { const line = `${text(meter)} ${Math.round(bpm)}`; if (line !== said.at(-1)) said.push(line); } });
    expect(said.map((l) => l.split(' ')[0]).filter((m, i, a) => m !== a[i - 1])).toEqual(['4/4', '7/4', '4/4']); expect(said.length).toBeLessThanOrEqual(6);
  });
  test('one odd bar does not change the signature', () => {
    const { log } = listen(groove([...bars(7, 4), ...bars(1, 2), ...bars(8, 4)], 120)); expect(log.filter((l) => l.now > 9 && l.meter !== '4/4' && l.meter !== null)).toEqual([]);
  });
  test('four bars of 7/4 on one chord inside 4/4, as in Nyanyian Kemenangan', () => {
    const g = groove([...bars(10, 4), ...bars(4, 7), ...bars(10, 4)], 152); g.changes = g.changes.filter((c) => c <= g.downbeats[10] + 0.01 || c >= g.downbeats[14] - 0.01);
    const { r, log } = listen(g), first = g.downbeats[10], back = g.downbeats[14];
    // four bars could still be chance while they are being played: only the whole song settles it
    for (let i = 0; i < 24; i++) expect(text(r.readingAt(g.downbeats[i] + 0.1).meter), `bar ${i + 1}`).toBe(i >= 10 && i < 14 ? '7/4' : '4/4');
    expect(placed(g)).toBeGreaterThan(0.97);
    expect(log.filter((l) => l.now > back + 3 * 1.58 + 1.8).every((l) => l.meter === '4/4')).toBe(true);
    for (let i = 11; i < 14; i++) { const p = r.positionAt(g.downbeats[i] + 0.01)!, q = r.positionAt(g.downbeats[i + 1] + 0.01)!; expect(Math.round(p.beat)).toBe(0); expect(q.bar - p.bar).toBe(1); }
    expect(first).toBeGreaterThan(0);
  });
});

/** Share of the beats whose place in the bar is the true one, judged once the whole song has been heard. */
function placed(g: Groove): number {
  const { r } = listen(g), count = g.bars.map((b) => b.beats), beats = r.beatsFrom(0);
  let right = 0;
  g.downbeats.forEach((d, i) => { const step = ((g.downbeats[i + 1] ?? d + 1.6) - d) / count[i]; for (let k = 0; k < count[i]; k++) { const b = beats.find((q) => Math.abs(q.t - d - k * step) < 0.08); right += +(b?.at === k); } });
  return right / count.reduce((a, v) => a + v, 0);
}
test('the beat keeps its place through a stretch played off the beat', () => {
  // for four bars most of the band plays a third of a beat early, as in the quiet verse of "Kau 1, 2, 3..."
  const a = groove(bars(48, 4), 160), step = 60 / 160, from = a.downbeats[20], to = a.downbeats[24], audio = a.audio.slice(), shift = Math.round(0.33 * step * SR);
  for (let i = Math.round(from * SR); i < to * SR; i++) audio[i] = 0.6 * a.audio[i + shift] + 0.5 * a.audio[i];
  const { r } = listen({ ...a, audio }); for (const b of a.beats.filter((t) => t > to + 2 && t < a.beats.at(-1)! - 0.5)) expect(Math.min(...r.beats.map((q) => Math.abs(q - b))), `${b}`).toBeLessThan(0.05);
  for (const b of a.beats.filter((t) => t > from + 1 && t < to - 1)) expect(Math.min(...r.beats.map((q) => Math.abs(q - b))), `${b}`).toBeLessThan(0.05);
});
test('with the whole song there, beats are even though the players are not', () => {
  const g = groove(bars(32, 4), (t) => 120 * (1 + 0.05 * Math.sin(37 * t))), r = new RhythmTracker(SR); r.push(g.audio); for (const c of g.changes) r.noteChordChange(c, 1); r.update(true);
  const t = r.beats.slice(4, -4), gaps = t.slice(1).map((v, i) => v - t[i]); expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.016);
});
describe('the moment a tempo changes', () => {
  // the bar before may be silent, soft, or a drum fill: the change belongs to the first beat of the new tempo all the same
  test.each<[number, number, string]>([[153, 120, 'plain'], [153, 120, 'soft'], [120, 153, 'silent'], [140, 90, 'silent'], [153, 120, 'silent'], [90, 140, 'soft'], [80, 120, 'plain']])('%i to %i, the bar before %s', (a, b, before) => {
    const until = groove(bars(24, 4), a), at = until.downbeats[23] + 240 / a, g = groove(bars(48, 4), (t) => (t < at - 0.01 ? a : b)), audio = g.audio.slice(), change = g.downbeats[24];
    if (before !== 'plain') for (let i = Math.round(g.downbeats[23] * SR); i < change * SR - 400; i++) audio[i] *= before === 'silent' ? 0 : 0.12;
    const r = new RhythmTracker(SR); r.push(audio); for (const c of g.changes) r.noteChordChange(c, 1); r.update(true);
    expect(r.readingAt(change - 0.1).bpm).toBe(a); expect(r.readingAt(change + 0.02).bpm).toBe(b);
    for (const t of g.beats.filter((q) => Math.abs(q - change) < 4)) expect(Math.min(...r.beats.map((q) => Math.abs(q - t))), `${t - change}`).toBeLessThan(0.05);
    expect(r.beatsFrom(change - 0.05)[0]).toMatchObject({ at: 0 });
  });
});
describe('beat 1', () => {
  test('stays put when chords come a beat early or late for many bars', () => {
    const g = groove(bars(48, 4), 160), step = 60 / 160;
    g.changes = g.downbeats.map((d, i) => (i % 16 > 10 ? d - step : i % 16 > 7 ? d + 2 * step : d));
    expect(placed(g)).toBeGreaterThan(0.97);
  });
  test('is found again after a tempo change that cuts a bar short', () => {
    const a = groove([...bars(16, 4), ...bars(1, 3)], 120), b = groove(bars(24, 4), 153), off = a.beats.at(-1)! + 0.5 - b.beats[0], audio = new Float32Array(Math.round(off * SR) + b.audio.length);
    audio.set(a.audio.subarray(0, Math.round(off * SR))); b.audio.forEach((v, i) => { audio[Math.round(off * SR) + i] += v; });
    const { r } = listen({ audio, beats: [], downbeats: [], bars: [], changes: [...a.changes, ...b.changes.map((t) => t + off)] }), firsts = r.beatsFrom(off + 4).filter((q) => q.at === 0 && q.t < off + b.beats.at(-1)!);
    expect(firsts.length).toBeGreaterThan(15); for (const f of firsts) expect(Math.min(...b.downbeats.map((d) => Math.abs(d + off - f.t))), `${f.t}`).toBeLessThan(0.08);
  });
});

describe('honesty', () => {
  const claims = (g: Groove) => { const seen: { now: number; meter: string | null }[] = []; listen(g, (r, now) => { const m = r.readingAt(now - 4).meter; seen.push({ now, meter: text(m) }); }); return seen; };
  test('no time signature is claimed from a few beats', () => { for (const beats of [3, 4]) for (const c of claims(groove(bars(12, beats), 120))) if (c.now < 6) expect([null, `${beats}/4`]).toContain(c.meter); });
  test('a plain click has a tempo but no time signature', () => {
    const audio = new Float32Array(SR * 24), click = noise(0.02, 0.3, 9); for (let t = 0.2; t < 23.5; t += 0.5) audio.set(click, Math.round(t * SR));
    const { r } = listen({ audio, beats: [], downbeats: [], bars: [], changes: [] }); expect(r.bpm).toBeCloseTo(120, 0); expect(r.meter).toBeNull(); expect(r.readingAt(15).meter).toBeNull(); expect(r.beatsFrom(0)).toEqual([]);
  });
  test('after the beat stops and returns, nothing odd is claimed', () => {
    const a = groove(bars(8, 4), 120), b = groove(bars(10, 4), 120), gap = 5, off = a.audio.length / SR + gap, audio = new Float32Array(a.audio.length + gap * SR + b.audio.length); audio.set(a.audio); audio.set(b.audio, a.audio.length + gap * SR);
    const g = { audio, beats: [...a.beats, ...b.beats.map((t) => t + off)], downbeats: [], bars: [], changes: [...a.changes, ...b.changes.map((t) => t + off)] };
    expect(claims(g).filter((c) => c.meter && c.meter !== '4/4')).toEqual([]);
  });
});
describe('place in the bar', () => {
  test('when the drums stop, the bars are counted on in time', () => {
    const g = groove(bars(10, 4), 120), pad = chord([48, 55, 60, 64], 8, { decay: 1000, harmonics: 4, amp: 0.03 }), audio = new Float32Array(g.audio.length + pad.length); audio.set(g.audio); audio.set(pad, g.audio.length);
    const { r } = listen({ ...g, audio }), end = g.beats.at(-1)!, on = r.beatsFrom(end + 0.25); expect(on.length).toBeGreaterThanOrEqual(12); expect(on.length).toBeLessThanOrEqual(17);
    on.forEach((b, i) => { expect(Math.abs(b.t - end - (i + 1) * 0.5)).toBeLessThan(0.06); expect(b.at).toBe(i % 4); expect(b.beats).toBe(4); }); expect(on[4].bar - on[0].bar).toBe(1);
  });
  test('syncopated chords stay where they are, never pulled to a beat', () => {
    const g = groove(bars(10, 4), 100), { r } = listen(g), beat = 0.6;
    for (const b of [0, 0.5, 1, 1.5, 0.25, 1.75, 2.66]) { const p = r.positionAt(g.downbeats[7] + b * beat)!; const off = Math.abs(p.beat - b); expect(Math.min(off, 4 - off), `beat ${b}: ${p.beat}`).toBeLessThan(0.06); }
  });
  test('a pickup is bar 0', () => {
    const g = groove(bars(10, 4), 100, { pickup: 1 }), { r } = listen(g);
    expect(r.positionAt(g.beats[0] + 0.05)!.bar).toBe(0); expect(r.positionAt(g.downbeats[0] + 0.05)).toMatchObject({ bar: 1 }); expect(r.positionAt(g.downbeats[5] + 0.05)!.bar).toBe(6);
  });
  test('6/8 counts eighths', () => { const g = groove(bars(10, 6, 8), 70), { r } = listen(g), p = r.positionAt(g.downbeats[7] + (60 / 70) * 1.5)!; expect(Math.abs(p.beat - 4.5)).toBeLessThan(0.1); });
  test('a reset starts again', () => { const g = groove(bars(8, 4), 120), { r } = listen(g); r.reset(); expect(r.bpm).toBeNull(); expect(r.beats).toEqual([]); });
});
test('costs at most 25 ms an update after eight minutes', () => {
  const g = groove(bars(40, 4), 120), r = new RhythmTracker(SR), times: number[] = [];
  for (let k = 0; k < 6; k++) for (let at = 0; at + STEP <= g.audio.length; at += STEP) { const t = performance.now(); r.push(g.audio.subarray(at, at + STEP)); r.update(); times.push(performance.now() - t); }
  const last = times.slice(-300).sort((a, b) => a - b); expect(last[285]).toBeLessThan(25); expect(r.beats.length).toBeLessThan(1000);
}, 30_000);
