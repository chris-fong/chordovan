import { expect, test } from 'vitest';
import { CaptureWatch } from '../../src/extension/captureWatch.ts';

const quiet = new Float32Array(1024), loud = new Float32Array(1024).fill(0.1);

test('ten seconds of exact silence while playing means the site is blocked', () => {
  const w = new CaptureWatch(0); w.playing = true;
  for (let t = 0; t < 9900; t += 100) { w.block(quiet, t); expect(w.check(t)).toBeNull(); }
  w.block(quiet, 10000); expect(w.check(10000)).toBe('blocked');
});
test('silence while paused or unknown is not a fault', () => {
  const w = new CaptureWatch(0);
  for (let t = 0; t < 30000; t += 100) { w.block(quiet, t); expect(w.check(t)).toBeNull(); }
});
test('silence after real sound is just silence', () => {
  const w = new CaptureWatch(0); w.playing = true; w.block(loud, 0);
  for (let t = 100; t < 60000; t += 100) { w.block(quiet, t); expect(w.check(t)).toBeNull(); }
});
test('any sound restarts the count', () => {
  const w = new CaptureWatch(0); w.playing = true;
  for (let t = 0; t < 30000; t += 100) { w.block(t % 5000 ? quiet : loud, t); expect(w.check(t)).toBeNull(); }
});
test('no audio at all for five seconds means the stream is gone', () => {
  const w = new CaptureWatch(0); w.block(loud, 0);
  for (let t = 1000; t < 5000; t += 1000) expect(w.check(t)).toBeNull();
  expect(w.check(5000)).toBe('gone');
});
test('waking from sleep gives the stream five seconds to come back', () => {
  const w = new CaptureWatch(0); w.block(loud, 0); w.check(1000);
  expect(w.check(3_600_000)).toBeNull();
  w.block(loud, 3_600_500); expect(w.check(3_601_000)).toBeNull();
  for (let t = 3_602_000; t < 3_605_500; t += 1000) expect(w.check(t)).toBeNull();
  expect(w.check(3_605_500)).toBe('gone');
});
