import { expect, test } from 'vitest';
import { BassReader } from '../../src/analysis/bass.ts';
import { chord, mix, noise, note, SR } from '../synth.ts';

const read = (x: Float32Array) => { const r = new BassReader(SR), out: { t: number; bass: Float32Array }[] = []; for (let i = 0; i < x.length; i += 5512) out.push(...r.push(x.subarray(i, i + 5512))); return out; };
const top = (b: Float32Array) => b.reduce((m, v, i) => (v > b[m] ? i : m), 0);
const share = (x: Float32Array, pc: number) => { const f = read(x).filter((q) => q.t > 0.5 && q.t < 1.7); return f.filter((q) => top(q.bass) === pc && q.bass[pc] > 0).length / f.length; };
const over = [[60, 64, 67], [59, 62, 67], [57, 60, 64], [62, 65, 69]];
const notes = Array.from({ length: 20 }, (_, i) => 28 + i);                      // E1 to B2
const mean = (s: number[]) => s.reduce((a, v) => a + v, 0) / s.length;

test('names every bass note from E1 to B2 under a chord', () => {
  const s = notes.map((n) => share(mix(note(n, 2, { amp: 0.15 }), chord(over[n % 4], 2, { amp: 0.06 })), n % 12));
  expect(mean(s)).toBeGreaterThanOrEqual(0.95); expect(Math.min(...s)).toBeGreaterThan(0.7);
});
test('the lowest note wins even when the chord above is louder', () => {
  const s = notes.map((n) => share(mix(note(n, 2, { amp: 0.06, decay: 3 }), chord(over[n % 4], 2, { amp: 0.09, decay: 3 })), n % 12));
  expect(mean(s)).toBeGreaterThanOrEqual(0.9);
});
test('still right when small speakers or the mix have lost the fundamental', () => {
  const s = notes.map((n) => share(mix(note(n, 2, { amp: 0.15, first: 0.075 }), chord(over[n % 4], 2, { amp: 0.04 })), n % 12));
  expect(mean(s)).toBeGreaterThanOrEqual(0.9);
});
test('still right under noise as loud as the music', () => {
  const s = notes.map((n) => { const x = mix(note(n, 2, { amp: 0.15 }), chord(over[n % 4], 2, { amp: 0.06 })); return share(mix(x, noise(2, Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length), n)), n % 12); });
  expect(mean(s)).toBeGreaterThanOrEqual(0.85);
});
test('a note a third of a second long is heard', () => {
  const walk = [33, 35, 37, 38, 40, 42], x = mix(...walk.map((n, i) => { const y = new Float32Array(Math.round(2.5 * SR)); y.set(note(n, 0.375, { amp: 0.15 }), Math.round(i * 0.375 * SR)); return y; }));
  const f = read(x), right = walk.filter((n, i) => { const sum = new Float32Array(12); for (const q of f) if (q.t >= i * 0.375 + 0.1 && q.t < (i + 1) * 0.375) q.bass.forEach((v, k) => { sum[k] += v; }); return top(sum) === n % 12; });
  expect(right.length).toBeGreaterThanOrEqual(5);
});
test('readings are on one scale whatever the volume; silence is all zeros', () => {
  const x = mix(note(40, 2, { amp: 0.15 }), chord([60, 64, 67], 2, { amp: 0.06 })), loud = read(x), soft = read(x.map((v) => v * 0.1));
  loud.slice(5).forEach(({ bass }, i) => { expect(mean([...bass])).toBeCloseTo(0, 4); expect(mean([...bass].map((v) => v * v))).toBeCloseTo(1, 3); expect(top(soft[i + 5].bass)).toBe(top(bass)); });
  for (const { bass } of read(new Float32Array(SR * 2))) expect(Math.max(...bass.map(Math.abs))).toBe(0);
});
