import { expect, test } from 'vitest';
import { STATES } from '../../src/analysis/chordSpace.ts';
import { changeCosts, decodeChords, splitState } from '../../src/analysis/decode.ts';

const C = 0, D = 2, E = 4, F = 5, G = 7, Bb = 10, B = 11, FPS = 43, at = (root: number, quality = 'maj') => STATES.findIndex((s) => s?.root === root && s.quality === quality);
/** Each part says for how many frames a chord and a bass are favoured, and by how much a frame. */
function play(parts: { n: number; chord: number; bass: number; chordBy?: number; bassBy?: number }[], costs?: Float32Array, first?: number) {
  const n = parts.reduce((a, p) => a + p.n, 0), chords = new Float32Array(n * STATES.length), basses = new Float32Array(n * 12); let f = 0;
  for (const p of parts) for (let i = 0; i < p.n; i++, f++) { chords[f * STATES.length + p.chord] = p.chordBy ?? 4; basses[f * 12 + p.bass] = p.bassBy ?? 2; }
  const path = decodeChords(chords, basses, costs ?? new Float32Array(n).fill(14), first), out: { chord: number; bass: number; n: number }[] = [];
  for (const s of path) { const { chord, bass } = splitState(s), last = out.at(-1); if (last && last.chord === chord && last.bass === bass) last.n++; else out.push({ chord, bass, n: 1 }); }
  return out;
}

test('the bass names the slash', () => expect(play([{ n: 60, chord: at(G), bass: B }])).toEqual([{ chord: at(G), bass: B, n: 60 }]));
test('a new bass under the same chord is a new chord', () => expect(play([{ n: 60, chord: at(C), bass: C }, { n: 60, chord: at(C), bass: E }])).toEqual([{ chord: at(C), bass: C, n: 60 }, { chord: at(C), bass: E, n: 60 }]));
test('chord notes are believed sooner than odd ones', () => {
  expect(play([{ n: 60, chord: at(C), bass: E, bassBy: 0.4 }])[0].bass).toBe(E); expect(play([{ n: 60, chord: at(C), bass: F + 1, bassBy: 0.4 }])[0].bass).toBe(C);
  expect(play([{ n: 60, chord: at(C), bass: Bb, bassBy: 0.6 }])[0].bass).toBe(Bb); expect(play([{ n: 60, chord: at(C), bass: F + 1, bassBy: 2 }])[0].bass).toBe(F + 1);
});
test('no sign of a bass: root position', () => expect(play([{ n: 60, chord: at(D), bass: 3, bassBy: 0 }])[0].bass).toBe(D));
test('no chord has no bass', () => expect(play([{ n: 60, chord: 0, bass: B }])).toEqual([{ chord: 0, bass: -1, n: 60 }]));
test('a change of one beat is kept on the beat and dropped off it', () => {
  const parts = [{ n: 40, chord: at(C), bass: C, chordBy: 1 }, { n: 16, chord: at(G), bass: G, chordBy: 0.6, bassBy: 0.3 }, { n: 40, chord: at(C), bass: C, chordBy: 1 }], t = Float64Array.from({ length: 96 }, (_, f) => f / FPS);
  expect(play(parts, changeCosts(t, [40 / FPS, 56 / FPS])).length).toBe(3); expect(play(parts, changeCosts(t, [30 / FPS, 48 / FPS, 66 / FPS])).length).toBe(1);
});
test('a chord keeps its name through a passing 7th', () => {
  expect(play([{ n: 40, chord: at(G), bass: G, chordBy: 1 }, { n: 12, chord: at(G, '7'), bass: G, chordBy: 1.5 }, { n: 40, chord: at(G), bass: G, chordBy: 1 }], new Float32Array(92).fill(6)).length).toBe(1);
});
test('can be told where to start', () => {
  const first = 1 + (at(C) - 1) * 12 + C;
  expect(play([{ n: 3, chord: at(G), bass: G, chordBy: 1 }], undefined, first)).toEqual([{ chord: at(C), bass: C, n: 3 }]);
});
test('change costs: cheapest on a beat, cheaper half way in slow music, flat without beats', () => {
  const t = Float64Array.from({ length: 200 }, (_, f) => f / FPS), slow = changeCosts(t, [1, 1.75, 2.5]), quick = changeCosts(t, [1, 1.375, 1.75]), i = (s: number) => Math.round(s * FPS);
  expect(slow[i(1.75)]).toBeLessThan(slow[i(1.375)]); expect(slow[i(1.375)]).toBeLessThan(slow[i(1.2)]); expect(quick[i(1.5625)]).toBe(quick[i(1.2)]);
  expect(new Set(changeCosts(t, [])).size).toBe(1); expect(changeCosts(t, [1, 1.75])[i(4)]).toBe(changeCosts(t, [])[0]);
});
