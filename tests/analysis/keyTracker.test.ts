import { expect, test } from 'vitest';
import { formatKey, KeyTracker } from '../../src/analysis/keyTracker.ts';
import { formatChord, keySignature } from '../../src/analysis/names.ts';
import type { ChordLabel, Key, Quality } from '../../src/analysis/types.ts';

const TONES: Partial<Record<Quality, number[]>> = { maj: [0, 4, 7], min: [0, 3, 7] };
const c = (root: number, quality: Quality = 'maj'): ChordLabel => ({ root: ((root % 12) + 12) % 12, quality, bass: ((root % 12) + 12) % 12 });
const chroma = (l: ChordLabel) => { const a = new Float32Array(12).fill(0.05); for (const t of TONES[l.quality]!) a[(l.root + t) % 12] = 1; return a; };
/** Plays chords of two seconds each, in quarter-second pieces, and notes every change of reading. */
function play(chords: ChordLabel[], k = new KeyTracker()) {
  const log: { t: number; text: string; signature: number }[] = []; let t = 0;
  for (const l of chords) for (let i = 0; i < 8; i++) {
    k.push(l, 0.25, chroma(l)); t += 0.25;
    const now = k.current, text = now ? formatKey(now) : ''; if (now && text !== log.at(-1)?.text) log.push({ t, text, signature: now.signature });
  }
  return { k, log };
}
const times = (n: number, a: ChordLabel[]) => Array.from({ length: n }, () => a).flat();

test('G, C, D, Em is one sharp', () => expect(play(times(3, [c(7), c(0), c(2), c(4, 'min')])).k.current!.signature).toBe(1));
test('every major and minor key, from its main chords', () => {
  for (let tonic = 0; tonic < 12; tonic++) for (const mode of ['major', 'minor'] as const) {
    const q = mode === 'major' ? 'maj' : 'min', key: Key = { tonic, mode };
    const { k } = play(times(3, [c(tonic, q), c(tonic + 5, q), c(tonic + 7), c(tonic, q)]));
    expect(k.current!.signature, `${tonic} ${mode}`).toBe(keySignature(key)); expect(k.current!.key).toEqual(key);
  }
});
test('nothing is claimed in the first seconds', () => { const { log } = play([c(0), c(7), c(9, 'min'), c(5), c(0), c(7)]); expect(log[0].t).toBeGreaterThanOrEqual(4); });
test('a move up a tone shows within 12 s, once', () => {
  const inC = [c(0), c(5), c(7), c(9, 'min')], { log } = play([...times(4, inC), ...times(4, inC.map((l) => c(l.root + 2, l.quality)))]);
  const changed = log.filter((l) => l.t > 32); expect(changed.map((l) => l.signature)).toContain(2); expect(changed.find((l) => l.signature === 2)!.t).toBeLessThanOrEqual(44);
  expect(new Set(changed.map((l) => l.signature)).size).toBeLessThanOrEqual(1);
});
test('with the song heard, every moment has its key: the start from the first chord, a change where it happens', () => {
  const inC = [c(0), c(5), c(7), c(9, 'min')], { k } = play([...times(4, inC), ...times(4, inC.map((l) => c(l.root + 2, l.quality)))]);
  expect(k.at(0)!.signature).toBe(0); expect(k.at(28)!.signature).toBe(0); expect(k.at(38)!.signature).toBe(2); expect(k.at(60)!.signature).toBe(2);
  let changes = 0; for (let t = 0.25; t < 64; t += 0.25) changes += +(k.at(t)!.signature !== k.at(t - 0.25)!.signature); expect(changes).toBe(1);
});
test('a few bars that lean on another key do not change it', () => {
  const { k } = play([...times(4, [c(9), c(2), c(4), c(9)]), c(4), c(11), c(4), ...times(3, [c(9), c(2), c(4), c(9)])]);
  for (let t = 0; t < 60; t += 1) expect(k.at(t)!.signature, `${t} s`).toBe(3);
});
test('G major with a long E in it, as in Nyanyian Kemenangan, is not taken for A minor', () => {
  const k = new KeyTracker(), song: [number, ChordLabel][] = [[33, c(4, 'min')], [36, c(0)], [41, c(9, 'min')], [45, c(2)], [48, c(4)], [68, c(0)], [72, c(7)], [76, c(2)], [79, c(9, 'min')], [82, c(0)], [85, c(7)], [88, c(2)], [91, c(9, 'min')], [94, c(0)], [98, c(4)]];
  let shown = -9, turns = 0;
  song.forEach(([from, l], i) => { for (let t = from; t < (song[i + 1]?.[0] ?? 112); t += 0.25) { k.push(l, 0.25, chroma(l), t); const now = k.at(t - 2)?.signature ?? -9; if (now !== shown) { shown = now; turns++; } } });
  expect([40, 46, 74, 84, 92].map((t) => k.at(t)!.signature)).toEqual([1, 1, 1, 1, 1]); expect(k.at(55)!.signature).toBe(4); expect(k.at(110)!.signature).toBe(4);
  expect(turns, 'changes shown while listening').toBeLessThanOrEqual(5);
});
test('one borrowed chord changes nothing', () => {
  const { log } = play([...times(3, [c(0), c(5), c(7), c(0)]), c(5, 'min'), ...times(2, [c(0), c(7), c(5), c(0)])]);
  expect(new Set(log.map((l) => l.signature))).toEqual(new Set([0]));
});
test('Am, F, C, G has no sharps or flats, and does not pretend to know the mode', () => {
  const { k } = play(times(4, [c(9, 'min'), c(5), c(0), c(7)])); expect(k.current!.signature).toBe(0);
  if (!k.current!.key) expect(formatKey(k.current!)).toBe('No \u266F or \u266D');
});
test('after the key becomes F major, A# is written Bb', () => { const { k } = play(times(3, [c(5), c(10), c(0), c(5)])); expect(formatChord(c(10), k.current!.key)).toBe('Bb'); });
test('names', () => {
  expect(formatKey({ signature: 1, key: { tonic: 7, mode: 'major' } })).toBe('G major, 1\u266F'); expect(formatKey({ signature: -3, key: { tonic: 0, mode: 'minor' } })).toBe('C minor, 3\u266D');
  expect(formatKey({ signature: 0, key: { tonic: 0, mode: 'major' } })).toBe('C major'); expect(formatKey({ signature: 1, key: null })).toBe('1\u266F');
  expect(formatKey({ signature: -5, key: { tonic: 1, mode: 'major' } })).toBe('D\u266D major, 5\u266D');
});
test('silence and drums say nothing', () => { const k = new KeyTracker(); for (let i = 0; i < 80; i++) k.push(null, 0.25, new Float32Array(12)); expect(k.current).toBeNull(); });
test('a reset starts again', () => { const { k } = play(times(3, [c(0), c(5), c(7), c(0)])); k.reset(); expect(k.current).toBeNull(); });
