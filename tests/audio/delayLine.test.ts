import { expect, test } from 'vitest';
import { DelayLine } from '../../src/audio/delayLine.ts';

const DELAY = 192000, FADE = 480;

/** Feeds n frames of `value(k)` in blocks and returns what came out. */
function feed(line: DelayLine, n: number, value: (k: number) => number, block = 128): Float32Array {
  const all = new Float32Array(n);
  for (let at = 0; at < n; at += block) {
    const size = Math.min(block, n - at), input = [new Float32Array(size), new Float32Array(size)], output = [new Float32Array(size), new Float32Array(size)];
    for (let i = 0; i < size; i++) { input[0][i] = value(at + i); input[1][i] = -value(at + i); }
    line.process(input, output);
    for (let i = 0; i < size; i++) if (output[1][i] !== -output[0][i] && output[0][i] !== 0) throw new Error('channels differ');
    all.set(output[0], at);
  }
  return all;
}
const expectCount = (out: Float32Array, from: number, first: number, n: number) => {
  for (let i = 0; i < n; i++) if (out[from + i] !== first + i) throw new Error(`frame ${from + i}: ${out[from + i]}, expected ${first + i}`);
};

test.each([1, 128, 4096])('delays by exactly 192000 frames, blocks of %i', (block) => {
  const out = feed(new DelayLine(2, DELAY, FADE), DELAY + 20000, (k) => k + 1, block);
  expect(out.subarray(0, DELAY).every((v) => v === 0)).toBe(true);
  expectCount(out, DELAY, 1, 20000);
});

test('pause loses nothing and drops what the paused page sends', () => {
  const line = new DelayLine(2, DELAY, FADE);
  const before = feed(line, 300032, (k) => k + 1);
  const next = before[before.length - 1] + 1;
  line.pause();
  expect(line.accepting).toBe(false);
  feed(line, 50048, () => 0);
  line.resume();
  const after = feed(line, 250112, (k) => 300033 + k);
  expectCount(after, FADE, next + FADE, 250112 - FADE);
});

test('pause fades to silence without a click', () => {
  const line = new DelayLine(2, DELAY, FADE);
  feed(line, DELAY + 1280, () => 1);
  line.pause();
  const out = feed(line, 1024, () => 1);
  let last = 1;
  for (const v of out) { expect(Math.abs(v - last)).toBeLessThanOrEqual(1 / FADE + 1e-6); last = v; }
  expect(out.subarray(FADE).every((v) => v === 0)).toBe(true);
});

test('quick pause and resume does not click', () => {
  const line = new DelayLine(2, DELAY, FADE);
  feed(line, DELAY + 1280, () => 1);
  line.pause(); const a = feed(line, 128, () => 1); line.resume(); const b = feed(line, 1024, () => 1);
  let last = 1;
  for (const v of [...a, ...b]) { expect(Math.abs(v - last)).toBeLessThanOrEqual(1 / FADE + 1e-6); last = v; }
  expect(b[1023]).toBe(1);
});

test('flush refills from the next sample', () => {
  const line = new DelayLine(2, DELAY, FADE);
  feed(line, DELAY + 1280, () => 7);
  line.flush();
  expect(line.playedFrames).toBe(0);
  const out = feed(line, DELAY + 1280, (k) => k + 1);
  expect(out.subarray(0, DELAY).every((v) => v === 0)).toBe(true);
  expectCount(out, DELAY, 1, 1280);
});

test('playedFrames is the frame now at the speakers', () => {
  const line = new DelayLine(2, DELAY, FADE);
  feed(line, DELAY, () => 1); expect(line.playedFrames).toBe(0);
  feed(line, 1280, () => 1); expect(line.playedFrames).toBe(1280);
});

test('pausing while still filling keeps what was captured', () => {
  const line = new DelayLine(2, DELAY, FADE);
  feed(line, 1280, (k) => k + 1); line.pause(); feed(line, 12800, () => 0); line.resume();
  const out = feed(line, DELAY, (k) => 1281 + k);
  expect(out.subarray(0, DELAY - 1280).every((v) => v === 0)).toBe(true);
  expect(out[DELAY - 1]).toBe(1280);
});
