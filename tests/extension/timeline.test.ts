import { expect, test } from 'vitest';
import type { ChordEvent } from '../../src/analysis/engine.ts';
import type { ChordLabel, Quality } from '../../src/analysis/types.ts';
import { Timeline } from '../../src/extension/timeline.ts';

const l = (root: number, quality: Quality = 'maj', bass = root): ChordLabel => ({ root, quality, bass });
const detailed = (): Timeline => { const t = new Timeline(); t.detailed = true; return t; };
let id = 0;
const e = (startSec: number, label: ChordLabel | null, extra: Partial<ChordEvent> = {}): ChordEvent => ({ id: ++id, startSec, label, revised: false, ...extra });
const names = (t: Timeline, sec: number) => { const v = t.at(sec); return [v.previous, v.current, v.next, v.after].map((c) => c && c.name); };
function filled() { const t = detailed(); t.reset(1); t.add(1, [e(0, l(0)), e(2, l(7, 'maj', 11)), e(4, l(9, 'm7')), e(6, l(5, 'maj7')), e(8, l(0, 'maj', 4))]); return t; }

test('a chord shows from its exact start', () => {
  const t = detailed(); t.reset(1); t.add(1, [e(0, l(0)), e(10, l(7))]);
  expect(t.at(9.99).current!.name).toBe('C'); expect(t.at(10).current!.name).toBe('G');
});
test('previous, current, next and next but one', () => { expect(names(filled(), 3)).toEqual(['C', 'G/B', 'Am7', 'Fmaj7']); expect(names(filled(), 0.5)).toEqual([null, 'C', 'G/B', 'Am7']); });
test('what is not known yet is blank, never guessed', () => expect(names(filled(), 8.5)).toEqual(['Fmaj7', 'C/E', null, null]));
test('before the first chord there is nothing', () => { const t = detailed(); t.reset(1); expect(names(t, 0)).toEqual([null, null, null, null]); });
test('no harmony is N.C.', () => { const t = filled(); t.add(1, [e(10, null)]); expect(t.at(11).current).toMatchObject({ name: 'N.C.', parts: null }); });
test('nothing from before a skip ever shows, however many skips', () => {
  const t = filled();
  for (let k = 2; k < 22; k++) { t.reset(k); t.add(k - 1, [e(0, l(2))]); expect(names(t, 0.1)).toEqual([null, null, null, null]); }
  t.add(21, [e(0, l(4))]); expect(t.at(0.1).current!.name).toBe('E');
});
test('a better name for the chord on show appears at once', () => {
  const t = detailed(); t.reset(1); const g = e(0, l(7)); t.add(1, [g]); expect(t.at(1).current!.name).toBe('G');
  t.add(1, [{ ...g, label: l(7, 'maj', 11), revised: true }]); expect(t.at(1).current!.name).toBe('G/B'); expect(t.at(1).previous).toBeNull();
});
test('chords show in full, 9ths and 13ths included', () => {
  const t = detailed(); t.reset(1); t.add(1, [e(0, l(7, '13')), e(2, l(7, '9')), e(4, l(0))]);
  expect(names(t, 3)).toEqual(['G13', 'G9', 'C', null]);
});
test('a chord that settles into a fuller or plainer name of itself is one chord', () => {
  const t = detailed(); t.reset(1); t.add(1, [e(0, l(6, 'm7')), e(0.4, l(6, 'min')), e(2, l(9)), e(4, l(9, '7')), e(4.5, l(4))]);
  expect(t.chords.map((c) => [c.startSec, c.name])).toEqual([[0, 'F#m'], [2, 'A'], [4.5, 'E']]);
});
test('but a real change of type, or another bass, stays', () => {
  const t = detailed(); t.reset(1); t.add(1, [e(0, l(0)), e(2, l(0, 'maj7')), e(4, l(0, '7')), e(6, l(0, 'maj', 4)), e(6.4, l(0)), e(8, l(0, 'min')), e(8.4, l(0))]);
  expect(t.chords.map((c) => c.name)).toEqual(['C', 'Cmaj7', 'C7', 'C/E', 'C', 'Cm', 'C']);
});
test('the newest chord is not absorbed until it is known to be short', () => { const t = detailed(); t.reset(1); t.add(1, [e(0, l(9)), e(2, l(9, '7'))]); expect(t.chords.map((c) => c.name)).toEqual(['A', 'A7']); });
test('spelled for the key, and moved with it', () => {
  const t = detailed(); t.reset(1); t.key = { signature: -1, key: { tonic: 5, mode: 'major' } }; t.add(1, [e(0, l(10)), e(2, l(5, 'maj', 9))]);
  expect(names(t, 1)).toEqual([null, 'Bb', 'F/A', null]);
  t.transpose = 2; expect(names(t, 1)).toEqual([null, 'C', 'G/B', null]); t.transpose = -4; expect(names(t, 1)).toEqual([null, 'Gb', 'Db/F', null]);
  t.transpose = 12; expect(names(t, 1)).toEqual([null, 'Bb', 'F/A', null]);
});
test('hours of chords keep a bounded history', () => { const t = detailed(); t.reset(1); for (let i = 0; i < 5000; i++) t.add(1, [e(i, l(i % 12))]); expect(t.at(4999).previous!.name).toBeTruthy(); expect(t.size).toBeLessThan(500); });
test('a key once known stays until another is found', () => {
  const t = detailed(), a = { signature: 3, key: { tonic: 9, mode: 'major' as const } }; t.reset(1);
  t.hearKey(null); expect(t.key).toBeNull(); t.hearKey(a); t.hearKey(null); expect(t.key).toEqual(a);
  t.hearKey({ signature: 3, key: null }); expect(t.key).toEqual(a); t.hearKey({ signature: 5, key: null }); expect(t.key).toEqual({ signature: 5, key: null });
  t.reset(2); expect(t.key).toBeNull();
});

test('chords are simple unless asked for in detail; the slash stays', () => {
  const t = new Timeline(); t.reset(1); t.add(1, [e(0, l(2, 'maj9')), e(2, l(4, 'm7', 7)), e(4, l(11, 'm7b5')), e(6, l(7, '7sus4')), e(8, l(1, '7#5')), e(10, l(2, 'maj9')), e(12, l(2, '6'))]);
  expect(t.chords.map((c) => c.name)).toEqual(['D', 'Em/G', 'Bdim', 'Gsus4', 'C#aug', 'D']); t.detailed = true; expect(t.chords.map((c) => c.name)).toEqual(['Dmaj9', 'Em7/G', 'Bm7b5', 'G7sus4', 'C#7#5', 'Dmaj9', 'D6']);
});
test('numbers count from the key, or its relative major, and do not move when transposed', () => {
  const A = { signature: 3, key: { tonic: 9, mode: 'major' as const } }, chords = [l(9), l(2), l(9, 'maj', 1), l(4, '7'), l(6, 'm7'), l(7), l(1, 'maj', 5)], t = detailed(); t.reset(1); t.add(1, chords.map((c, i) => e(i * 2, c)));
  t.numbers = true; expect(t.chords[0].name).toBe('A');                                    // no key yet
  t.key = A; const want = ['1', '4', '1/3', '5 7', '6 m7', '\u266d7', '3/\u266f5']; expect(t.chords.map((c) => c.name)).toEqual(want);
  t.transpose = 3; expect(t.chords.map((c) => c.name)).toEqual(want); t.transpose = 0; t.key = { signature: 3, key: { tonic: 6, mode: 'minor' } }; expect(t.chords[4].name).toBe('6 m7');
});
test('after a key change numbers count from the new key, before it from the old', () => {
  const t = new Timeline(); t.reset(1); t.add(1, [e(0, l(9)), e(4, l(4)), e(6, l(9)), e(8, l(11)), e(12, l(6))]); t.keys = [{ t: 0, key: { signature: 3, key: { tonic: 9, mode: 'major' } } }, { t: 8, key: { signature: 5, key: { tonic: 11, mode: 'major' } } }];
  t.numbers = true; expect(t.chords.map((c) => c.name)).toEqual(['1', '5', '1', '1', '5']);
});
