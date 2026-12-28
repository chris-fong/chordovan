import { expect, test } from 'vitest';
import type { ChordEvent } from '../../src/analysis/engine.ts';
import { PRINT_HOP_S } from '../../src/analysis/fingerprint.ts';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { Learner, type Source } from '../../src/songs/learner.ts';
import { MAP_VERSION, type SongMap } from '../../src/songs/songMap.ts';
import { random } from '../fixtures.ts';

/** A pretend recording: its own prints, a chord every 2 s, steady beats. */
interface Tune { prints: Uint32Array; root: number; bpm: number; sec: number }
const tune = (seed: number, sec: number, bpm = 120): Tune => { const r = random(seed); return { prints: Uint32Array.from({ length: Math.round(sec / PRINT_HOP_S) }, () => (((r() + 1) * 2 ** 31) >>> 0) || 1), root: seed % 12, bpm, sec }; };
const quiet = (sec: number): Tune => ({ prints: new Uint32Array(Math.round(sec / PRINT_HOP_S)), root: -1, bpm: 0, sec });
class Library { songs = new Map<string, SongMap>(); writes = 0; save = (s: SongMap) => { this.songs.set(s.id, s); this.writes++; }; remove = (id: string) => { this.songs.delete(id); }; get all() { return [...this.songs.values()]; } }

/** Plays parts of tunes one after another as one unbroken listen, the way the worker would. Notes what is shown for each second heard. */
function play(lib: Library, parts: [Tune, number, number][], { stop = true, at }: { stop?: boolean; at?: (t: number, l: Learner) => void } = {}) {
  const l = new Learner(lib.all, lib, () => 1000); l.begin('A title');
  const line = parts.flatMap(([t, a, b], n) => { const from = parts.slice(0, n).reduce((s, p) => s + p[2] - p[1], 0); return [{ t, a, from, to: from + b - a }]; }), end = line.at(-1)!.to;
  const chords: ChordEvent[] = []; let id = 1; for (const p of line) for (let s = Math.ceil(p.a / 2) * 2; s < p.a + p.to - p.from; s += 2) chords.push({ id: id++, startSec: p.from + s - p.a, label: p.t.root < 0 ? null : { root: (p.t.root + (s / 2) % 5) % 12, quality: 'maj', bass: (p.t.root + (s / 2) % 5) % 12 }, revised: false });
  const seen: { sec: number; next: string; known: number; bpm: number | null }[] = []; let sent = 0, print = 0;
  for (let now = 0.25; now <= end + 1e-9; now += 0.25) {
    const known = Math.max(0, now - 1.2), fresh: number[] = [];
    for (; (print + 4) * PRINT_HOP_S <= now; print++) { const s = print * PRINT_HOP_S, p = line.find((q) => s < q.to) ?? line.at(-1)!; fresh.push(p.t.prints[Math.round((p.a + s - p.from) / PRINT_HOP_S)] ?? 0); }
    const beats: BeatInBar[] = []; for (const p of line) if (p.t.bpm) for (let i = 0, t = p.from; t < Math.min(p.to, known); i++, t += 60 / p.t.bpm) beats.push({ t, bar: 1 + Math.floor(i / 4), at: i % 4, beats: 4, unit: 4 });
    const source: Source = { knownUntil: known, beatsFrom: (s) => beats.filter((b) => b.t >= s), readingAt: (s) => ({ key: null, bpm: line.find((q) => s < q.to)?.t.bpm || null, meter: null }) };
    const events: ChordEvent[] = []; while (sent < chords.length && chords[sent].startSec < known) events.push(chords[sent++]);
    l.hear(fresh); l.learn(events, source); at?.(now, l);
    const heard = Math.max(0, now - 4), v = l.view(heard, source); seen.push({ sec: heard, next: String(v.events.find((e) => e.startSec > heard)?.label?.root ?? '-'), known: v.knownUntil - heard, bpm: v.reading.bpm });
  }
  if (stop) l.finish(); return { l, seen };
}
test('a walking bass is settled in what is shown and in what is saved', () => {
  const lib = new Library(), l = new Learner([], lib, () => 0), t = tune(2, 60), source: Source = { knownUntil: 58, beatsFrom: () => [], readingAt: () => ({ key: null, bpm: null, meter: null }) }, label = (bass: number) => ({ root: 0, quality: 'maj' as const, bass });
  l.begin(''); l.hear(t.prints); l.learn([[0, 0], [10, 4], [10.5, 5], [11, 0]].map(([startSec, bass], i) => ({ id: i + 1, startSec, label: label(bass), revised: false })), source);
  expect(l.view(40, source).events.map((e) => e.label!.bass)).toEqual([0]); l.finish(); expect(lib.all[0].pieces[0].chords.map((c) => c.label!.bass)).toEqual([0]);
});
const A = tune(1, 120), B = tune(6, 120, 90), C = tune(3, 100, 100);

test('a replay knows the whole song before its first sound is heard', () => {
  const lib = new Library(), first = play(lib, [[A, 0, 120]]); expect(lib.all.length).toBe(1); expect(lib.all[0]).toMatchObject({ version: MAP_VERSION, title: 'A title' }); expect(first.seen.at(-1)!.known).toBeLessThan(4);
  const again = play(lib, [[A, 0, 120]]); expect(lib.all.length).toBe(1); for (const s of again.seen.filter((q, i) => i > 16 && q.sec < 100)) expect(s.known).toBeGreaterThan(15); expect(lib.all[0].pieces.length).toBe(1);
});
test('starting anywhere finds the place', () => { const lib = new Library(); play(lib, [[A, 0, 120]]); const { seen } = play(lib, [[A, 47.3, 90]]); const s = seen.find((q) => q.sec === 5)!; expect(s.known).toBeCloseTo(120 - 1.2 - 52.3, 0); expect(s.next).toBe(String((A.root + 27 % 5) % 12)); });
test('two halves heard at different times become one song', () => {
  const lib = new Library(); play(lib, [[A, 50, 120]]); play(lib, [[A, 0, 70]]); expect(lib.all.length).toBe(1); const { pieces } = lib.all[0]; expect(pieces.at(-1)!.to - pieces[0].from).toBeCloseTo(118.8, 0); for (let i = 1; i < pieces.length; i++) expect(pieces[i].from).toBeCloseTo(pieces[i - 1].to, 3);
});
test('a new song after a known one is noticed, and nothing of the old one is shown over it', () => {
  const lib = new Library(); play(lib, [[A, 0, 120]]); const { seen } = play(lib, [[A, 0, 60], [B, 0, 120]]); expect(lib.all.length).toBe(2);
  for (const s of seen.filter((q) => q.sec > 66)) { expect(s.known).toBeLessThan(5); expect(s.bpm).toBe(90); }
  const b = lib.all.find((s) => s.pieces[0].readings.some((r) => r.bpm === 90))!; expect(Math.abs(b.pieces[0].to - b.pieces[0].from - 118.8)).toBeLessThan(6);
  expect(play(lib, [[B, 0, 60]]).seen.find((q) => q.sec === 10)!.known).toBeGreaterThan(80);
});
test('songs that run into each other are each found again on their own', () => { const lib = new Library(); play(lib, [[A, 0, 120], [B, 0, 120], [C, 0, 100]]); for (const t of [C, A, B]) expect(play(lib, [[t, 0, 60]]).seen.find((q) => q.sec === 8)!.known).toBeGreaterThan(60); });
test('a known song after an unknown one is found, and the unknown one is kept apart', () => {
  const lib = new Library(); play(lib, [[A, 0, 120]]); play(lib, [[C, 0, 100], [A, 0, 120]]); const a = lib.all.find((s) => s.pieces.some((p) => p.readings.some((r) => r.bpm === 120)))!;
  expect(play(lib, [[A, 0, 60]]).seen.find((q) => q.sec === 8)!.known).toBeGreaterThan(80); expect(play(lib, [[C, 0, 60]]).seen.find((q) => q.sec === 8)!.known).toBeGreaterThan(60); expect(a).toBeDefined();
});
test('a track the site announces starts a new map', () => {
  const lib = new Library(); let told = false; play(lib, [[A, 0, 100], [C, 0, 100]], { at: (t, l) => { if (!told && t >= 100) { told = true; l.title('Next', true); } } });
  expect(lib.all.map((s) => s.title).sort()).toEqual(['A title', 'Next']);
});
test('a stop between songs starts a new map', () => { const lib = new Library(); play(lib, [[A, 0, 120], [quiet(3), 0, 3], [B, 0, 120]]); expect(lib.all.length).toBe(2); });
test('adverts and snippets are not saved', () => { const lib = new Library(); play(lib, [[A, 0, 30]]); play(lib, [[quiet(80), 0, 80]]); expect(lib.all).toEqual([]); });
test('a replay that teaches nothing new is hardly written', () => { const lib = new Library(); play(lib, [[A, 0, 120]]); lib.writes = 0; play(lib, [[A, 0, 120]]); expect(lib.writes).toBeLessThanOrEqual(1); });
test('saves as it goes, so closing the tab loses little', () => { const lib = new Library(); play(lib, [[A, 0, 100]], { stop: false }); expect(lib.all.length).toBe(1); const p = lib.all[0].pieces[0]; expect(p.to - p.from).toBeGreaterThan(85); expect(lib.writes).toBeLessThan(9); });
test('a song that loops is known the second time round', () => {
  const lib = new Library(); let told = false; const { seen } = play(lib, [[A, 0, 120], [A, 0, 60]], { at: (t, l) => { if (!told && t >= 120) { told = true; l.split(); } } });
  expect(seen.find((q) => q.sec === 126)!.known).toBeGreaterThan(80); expect(lib.all.length).toBe(1);
});
test('a map from an older version is not used, and is replaced', () => { const lib = new Library(); play(lib, [[A, 0, 120]]); const [s] = lib.all; lib.songs.set(s.id, { ...s, version: 'an older build' }); expect(play(lib, [[A, 0, 120]]).seen.find((q) => q.sec === 20)!.known).toBeLessThan(4); expect(lib.all.filter((q) => q.version === MAP_VERSION).length).toBe(1); });
test('a song read by other analysis code is not shown again but read anew', () => {
  const lib = new Library(), old = { id: 'old', key: 'youtube:x', version: 'an older build', title: '', heardAt: 1, pieces: [] }; lib.songs.set('old', old);
  const l = new Learner(lib.all, lib, () => 0); expect(l.named('youtube:x')).toBeNull(); expect(lib.all).toEqual([]);
  l.add({ ...old, id: 'new', version: MAP_VERSION }); expect(l.named('youtube:x')?.id).toBe('new'); expect(new Learner(lib.all, lib, () => 0).named('youtube:x')?.id).toBe('new');
});
