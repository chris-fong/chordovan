import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import type { ChordLabel } from '../../src/analysis/types.ts';
import { PRINT_HOP_S } from '../../src/analysis/fingerprint.ts';
import { addPiece, type Piece, shown, type SongMap } from '../../src/songs/songMap.ts';

const l = (root: number): ChordLabel => ({ root, quality: 'maj', bass: root }), G = { signature: 1, key: null };
/** A stretch from `from` to `to`: a chord every 2 s on root `root`, 4/4 at 120. */
function piece(from: number, to: number, root = 0, bpm = 120): Piece {
  const beats: BeatInBar[] = []; for (let i = 0, t = from; t < to; i++, t += 0.5) beats.push({ t, bar: 1 + Math.floor(i / 4), at: i % 4, beats: 4, unit: 4 });
  return { from, to, prints: new Uint32Array(Math.round((to - from) / PRINT_HOP_S)).fill(root + 1), chords: Array.from({ length: Math.ceil((to - from) / 2) }, (_, i) => ({ startSec: from + 2 * i, label: l((root + i) % 2 ? 7 : root) })), beats, readings: [{ t: from, key: G, bpm, meter: { beats: 4, unit: 4 } }] };
}
const song = (...p: Piece[]): SongMap => ({ id: 'a', version: '1', title: '', heardAt: 0, pieces: p }), spans = (s: SongMap) => s.pieces.map((p) => [p.from, p.to]);

test('a longer listen takes the place of a shorter one inside it', () => expect(spans(addPiece(song(piece(20, 50)), piece(0, 100)))).toEqual([[0, 100]]));
test('a short listen inside a long one adds nothing', () => { const s = song(piece(0, 100)), out = addPiece(s, piece(20, 50, 4)); expect(spans(out)).toEqual([[0, 100]]); expect(out.pieces[0].chords.every((c) => c.label!.root !== 4)).toBe(true); });
test('parts that only touch are kept side by side, without overlap', () => {
  const out = addPiece(song(piece(0, 60)), piece(50, 90, 4)); expect(spans(out)).toEqual([[0, 60], [60, 90]]);
  const [a, b] = out.pieces; expect(b.chords[0].startSec).toBe(60); expect(b.chords[0].label).not.toBeNull(); expect(b.beats[0].t).toBeGreaterThanOrEqual(60 - 1e-6); expect(b.readings[0].t).toBe(60); expect(b.prints.length).toBeCloseTo(30 / PRINT_HOP_S, -1); expect(a.to).toBe(60);
  expect(spans(addPiece(song(piece(0, 20)), piece(10, 90, 4)))).toEqual([[0, 10], [10, 90]]);
});
test('a gap stays a gap until it is heard', () => { let s = addPiece(song(piece(0, 30)), piece(60, 90)); expect(spans(s)).toEqual([[0, 30], [60, 90]]); s = addPiece(s, piece(25, 65)); expect(s.pieces.at(-1)!.to).toBe(90); expect(s.pieces[0].from).toBe(0); for (let i = 1; i < s.pieces.length; i++) expect(s.pieces[i].from).toBeCloseTo(s.pieces[i - 1].to, 6); });
test('the listen may start before the first one did', () => expect(spans(addPiece(song(piece(0, 30)), piece(-60, 20, 2)))).toEqual([[-60, 20], [20, 30]]));

const live = (from: number, to: number) => { const p = piece(from, to, 9, 100); return { events: p.chords.map((c, i) => ({ id: i + 1, ...c, revised: false })), beats: p.beats, knownUntil: to, reading: { key: null, bpm: 100, meter: null } }; };
test('a known song shows what comes, not only what has been heard', () => {
  // three seconds in: the song started 10 s before this listen did
  const v = shown(song(piece(0, 100)), 10, live(0, 4), 0.5); expect(v.knownUntil).toBe(90); expect(v.events.length).toBeGreaterThan(40); expect(v.events[0].startSec).toBeLessThanOrEqual(0); expect(v.events.every((e) => e.label?.root !== 9)).toBe(true);
  expect(v.reading).toEqual({ key: G, bpm: 120, meter: { beats: 4, unit: 4 } }); expect(v.beats[0].t).toBeLessThanOrEqual(0.5); expect(v.beats.at(-1)!.t).toBeGreaterThan(20);
});
test('where the song is not known the live reading goes on, bars numbered straight through', () => {
  const v = shown(song(piece(0, 20)), 0, live(0, 40), 24); expect(v.knownUntil).toBe(40); expect(v.reading.bpm).toBe(100);
  const seam = v.events.filter((e) => e.startSec >= 20); expect(seam.length).toBeGreaterThan(5); expect(v.events.filter((e) => e.startSec < 20).every((e) => e.label!.root !== 9)).toBe(true); expect(new Set(v.events.map((e) => e.id)).size).toBe(v.events.length);
  for (let i = 1; i < v.beats.length; i++) { expect(v.beats[i].t).toBeGreaterThan(v.beats[i - 1].t); const d = v.beats[i].bar - v.beats[i - 1].bar; expect(d === 0 || d === 1).toBe(true); }
});
test('ahead of a gap, only what is really known counts as known', () => { const v = shown(song(piece(0, 20), piece(60, 90)), 0, live(0, 8), 5); expect(v.knownUntil).toBe(20); });
