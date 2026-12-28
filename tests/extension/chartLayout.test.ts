import { describe, expect, test } from 'vitest';
import { type ChartChord, layoutChart, type Measure } from '../../src/extension/chartLayout.ts';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';

/** Beats for a run of bars; one beat lasts one second. Compound bars have a beat per three eighths. */
function beatsOf(bars: [number, 4 | 8][], firstBar = 1, partial?: number): BeatInBar[] {
  const out: BeatInBar[] = []; let t = 0;
  bars.forEach(([beats, unit], b) => { const compound = unit === 8 && beats % 3 === 0 && beats > 3, n = compound ? beats / 3 : beats; for (let i = 0; i < n; i++) { if (partial !== undefined && b === 0 && i < n - partial) continue; out.push({ t: t++, bar: firstBar + b, at: i, beats, unit }); } });
  return out;
}
const chords = (...list: [number, string][]): ChartChord[] => list.map(([startSec, name], i) => ({ id: i + 1, startSec, name }));
/** Writes a measure the way the panel draws it: `_` one line above, `=` two. */
const draw = (m: Measure) => m.cells.map((c) => (c.lines ? (c.lines === 1 ? '_' : '=') : '') + c.slots.map((s) => (s.kind === 'chord' ? s.name : s.kind === 'hold' ? '.' : ' ')).join('')).join(' ');
const lay = (beats: BeatInBar[], c: ChartChord[], heard = 0, knownUntil = 1e9) => layoutChart(beats, c, heard, knownUntil);

describe('simple time', () => {
  test('the example from the start: C . . C/E | F', () => expect(lay(beatsOf([[4, 4], [4, 4]]), chords([0, 'C'], [3, 'C/E'], [4, 'F'])).map(draw)).toEqual(['C . . C/E', 'F . . .']));
  test('two chords in one beat share a line', () => expect(draw(lay(beatsOf([[4, 4]]), chords([0, 'Am'], [0.5, 'G'], [2, 'F']))[0])).toBe('_AmG . F .'));
  test('four chords in two beats', () => expect(draw(lay(beatsOf([[4, 4]]), chords([0, 'C'], [0.5, 'D'], [1, 'Em'], [1.5, 'F']))[0])).toBe('_CD _EmF . .'));
  test('a chord on the half beat', () => expect(draw(lay(beatsOf([[4, 4]]), chords([0, 'C'], [1.5, 'G']))[0])).toBe('C _.G . .'));
  test('quarters of a beat get two lines', () => { expect(draw(lay(beatsOf([[4, 4]]), chords([0, 'C'], [1.25, 'G'], [2.75, 'F']))[0])).toBe('C =.G.. =...F .'); });
  test('a swung half beat is written as a half', () => expect(draw(lay(beatsOf([[4, 4]]), chords([0, 'C'], [1.66, 'G']))[0])).toBe('C _.G . .'));
  test('a hair early or late is on the beat', () => expect(lay(beatsOf([[4, 4], [4, 4]]), chords([0.05, 'C'], [2.07, 'G'], [3.95, 'F'])).map(draw)).toEqual(['C . G .', 'F . . .']));
});
describe('compound time, as in number notation', () => {
  test('9/8 groups three under one line', () => expect(draw(lay(beatsOf([[9, 8]]), chords([0, 'D'], [2, 'A/C#']))[0])).toBe('_D.. _... _A/C#..'));
  test('chords on single eighths', () => expect(draw(lay(beatsOf([[6, 8]]), chords([0, 'G'], [0.67, 'D'], [1.33, 'Em']))[0])).toBe('_G.D _.Em.'));
});
describe('bars', () => {
  test('a whole song is laid out at once, every beat and chord with its time', () => {
    const m = layoutChart(beatsOf(Array(20).fill([4, 4])), chords([0, 'C'], [9, 'G'], [70, 'F']), -1, 1e9, true); expect(m.length).toBe(20); expect(m.at(-1)!.line - m[0].line).toBe(9); expect(m.map((q) => q.start)).toEqual(m.map((_, i) => 4 * i));
    expect(m[2].cells.map((q) => q.t)).toEqual([8, 9, 10, 11]); expect(m[2].cells[1].slots[0]).toMatchObject({ name: 'G', at: 9 }); expect(m[4].cells[0].slots[0]).toMatchObject({ name: 'G', at: 16, again: true });
  });
  test('a held chord is written again at the start of a line, dots elsewhere', () => {
    const m = lay(beatsOf(Array(6).fill([4, 4])), chords([0, 'C#m']), 0); expect(m.map(draw)).toEqual(['C#m . . .', '. . . .', 'C#m . . .', '. . . .', 'C#m . . .', '. . . .']);
    expect(m[2].cells[0].slots[0]).toMatchObject({ again: true });
  });
  test('7/4 bars have seven beats, and the change shows', () => { const m = lay(beatsOf([[4, 4], [7, 4], [4, 4]]), chords([0, 'A'], [4, 'C#m'], [11, 'F#m'])); expect(m.map((q) => q.cells.length)).toEqual([4, 7, 4]); expect(draw(m[1])).toBe('C#m . . . . . .'); });
  test('a pickup is as short as it is, on its own line', () => { const m = lay(beatsOf([[4, 4], [4, 4], [4, 4]], 0, 1), chords([0, 'G'], [1, 'C'])); expect(m.map(draw)).toEqual(['G', 'C . . .', '. . . .']); expect(m.map((q) => q.line)).toEqual([0, 1, 1]); });
  test('exactly one chord is lit: the one being heard, where it was last written', () => {
    const beats = beatsOf(Array(6).fill([4, 4])), c = chords([0, 'C#m'], [6, 'F#'], [7, 'C#m'], [22, 'A']);
    const lit = (sec: number) => [lay(beats, c, sec).flatMap((m) => m.cells.flatMap((q, i) => q.slots.flatMap((s) => (s.kind === 'chord' ? [{ at: s.at, text: `${m.bar}.${i} ${s.name}` }] : [])))).findLast((s) => s.at <= sec)?.text];
    expect(lit(1)).toEqual(['1.0 C#m']); expect(lit(6.5)).toEqual(['2.2 F#']); expect(lit(7.5)).toEqual(['2.3 C#m']); expect(lit(10)).toEqual(['3.0 C#m']); expect(lit(19)).toEqual(['5.0 C#m']); expect(lit(23)).toEqual(['6.2 A']);
  });
  test('what is not known yet is blank', () => expect(lay(beatsOf([[4, 4], [4, 4]]).slice(0, 6), chords([0, 'C'], [4, 'F']), 0, 5.5).map(draw)).toEqual(['C . . .', 'F .    ']));
  test('shows the line before the current one, then moves down', () => {
    const beats = beatsOf(Array(12).fill([4, 4])), at = (bar: number) => lay(beats, chords([0, 'C']), (bar - 1) * 4 + 1).map((m) => m.bar);
    expect(at(1)).toEqual([1, 2, 3, 4, 5, 6]); expect(at(4)).toEqual([1, 2, 3, 4, 5, 6]); expect(at(5)).toEqual([3, 4, 5, 6, 7, 8]);
  });
  test('no beats, no chart', () => { expect(lay([], chords([0, 'C']))).toEqual([]); expect(lay(beatsOf([[4, 4]]), chords([0, 'C']), 60)).toEqual([]); });
});
