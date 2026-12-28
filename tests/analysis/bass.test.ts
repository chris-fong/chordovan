import { expect, test } from 'vitest';
import { BassReader } from '../../src/analysis/bass.ts';
import { chord, mix, noise, note, SR } from '../synth.ts';

const read = (x: Float32Array) => { const r = new BassReader(SR), out: { t: number; bass: Float32Array }[] = []; for (let i = 0; i < x.length; i += 5512) out.push(...r.push(x.subarray(i, i + 5512))); return out; };
const top = (b: Float32Array) => b.reduce((m, v, i) => (v > b[m] ? i : m), 0);
const share = (x: Float32Array, pc: number) => { const f = read(x).filter((q) => q.t > 0.5 && q.t < 1.7); return f.filter((q) => top(q.bass) === pc && q.bass[pc] > 0).length / f.length; };
const over = [[60, 64, 67], [59, 62, 67], [57, 60, 64], [62, 65, 69]];
const notes = Array.from({ length: 20 }, (_, i) => 28 + i);                      // E1 to B2

test('names every bass note from E1 to B2 under a chord', () => {
  const s = notes.map((n) => share(mix(note(n, 2, { amp: 0.15 }), chord(over[n % 4], 2, { amp: 0.06 })), n % 12));
  expect(s.reduce((a, v) => a + v, 0) / s.length).toBeGreaterThanOrEqual(0.95); expect(Math.min(...s)).toBeGreaterThan(0.7);
});
test('still right when small speakers or the mix have lost the fundamental', () => {
  const s = notes.map((n) => share(mix(note(n, 2, { amp: 0.15, first: 0.075 }), chord(over[n % 4], 2, { amp: 0.04 })), n % 12));
  expect(s.reduce((a, v) => a + v, 0) / s.length).toBeGreaterThanOrEqual(0.9);
});
test('still right under noise as loud as the music', () => {
  const s = notes.map((n) => { const x = mix(note(n, 2, { amp: 0.15 }), chord(over[n % 4], 2, { amp: 0.06 })); return share(mix(x, noise(2, Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length), n)), n % 12); });
  expect(s.reduce((a, v) => a + v, 0) / s.length).toBeGreaterThanOrEqual(0.85);
});
test('each reading sums to 1, silence is all zeros', () => {
  for (const { bass } of read(note(40, 2)).slice(5)) expect(bass.reduce((a, v) => a + v, 0)).toBeCloseTo(1, 4);
  for (const { bass } of read(new Float32Array(SR * 2))) expect(Math.max(...bass)).toBe(0);
});
