import { expect, test } from 'vitest';
import { COLUMNS_MOST, HIGHEST, LOWEST, spectrum } from '../../src/web/spectrum.ts';

const SR = 22050, tone = (midi: number, sec: number): Float32Array => Float32Array.from({ length: sec * SR }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * i) / SR));
test('a note shows on its own row, for as long as it sounds', async () => {
  const x = new Float32Array(8 * SR); x.set(tone(45, 4)); x.set(tone(64, 4), 4 * SR);
  const s = await spectrum(x, SR), row = (c: number): number => { let best = 0; for (let r = 1; r < s.rows; r++) if (s.level[c * s.rows + r] > s.level[c * s.rows + best]) best = r; return LOWEST + best / s.perNote; };
  expect(Math.abs(row(Math.floor(s.columns * 0.25)) - 45)).toBeLessThan(0.6);
  expect(Math.abs(row(Math.floor(s.columns * 0.75)) - 64)).toBeLessThan(0.6);
});
test('levels are 0 to 1, silence is 0, and a long song stays a small picture', async () => {
  const s = await spectrum(new Float32Array(400 * SR), SR);
  expect(s.columns).toBeLessThanOrEqual(COLUMNS_MOST); expect(s.rows).toBe((HIGHEST - LOWEST) * s.perNote); expect(Math.max(...s.level.subarray(0, 5000))).toBe(0);
  const loud = await spectrum(tone(57, 3), SR); let most = 0; for (const v of loud.level) most = Math.max(most, v); expect(most).toBeGreaterThan(0.9); expect(most).toBeLessThanOrEqual(1);
});
test('a very short sound', async () => expect((await spectrum(tone(57, 0.1), SR)).columns).toBeGreaterThan(0));
