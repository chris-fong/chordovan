import { expect, test } from 'vitest';
import { differs, findPlace, type Printed, Printer, PRINT_HOP_S } from '../../src/analysis/fingerprint.ts';
import { ChromaStream } from '../../src/analysis/chroma.ts';
import { random } from '../fixtures.ts';
import { chord, mix, noise, note, SR } from '../synth.ts';

/** Two minutes of made-up music that never repeats itself exactly. */
function tune(seed: number, seconds = 60): Float32Array {
  const r = random(seed), out = new Float32Array(seconds * SR), roots = [36, 38, 40, 41, 43, 45, 47];
  for (let t = 0; t < seconds; ) { const len = 0.35 + 0.5 * Math.abs(r()), b = roots[Math.floor(Math.abs(r()) * 7) % 7], x = mix(note(b, len, { amp: 0.12 }), chord([b + 24, b + 27 + (r() > 0 ? 1 : 0), b + 31, b + 36 + Math.floor(3 * Math.abs(r()))], len, { amp: 0.05 })); out.set(x.subarray(0, Math.min(x.length, out.length - Math.round(t * SR))), Math.round(t * SR)); t += len; }
  return mix(out, noise(seconds, 0.004, seed));
}
const prints = (x: Float32Array): Uint32Array => { const c = new ChromaStream(SR), p = new Printer(SR, c.fftSize); return Uint32Array.from(c.push(x), (f) => p.push(f.mag, f.levelDb)); };
const songs = [11, 12, 13].map((seed) => tune(seed)), library: Printed[] = songs.map((x, i) => ({ id: `s${i}`, prints: prints(x), from: 0 }));

test('three seconds from anywhere find the song and the place', () => {
  for (const [song, at] of [[0, 0.02], [1, 17.31], [2, 44.777]]) {
    const hit = findPlace(prints(songs[song].subarray(Math.round(at * SR), Math.round((at + 3.6) * SR))), library)!;
    expect(hit.id).toBe(`s${song}`); expect(Math.abs(hit.at - at), `${hit.at} for ${at}`).toBeLessThan(PRINT_HOP_S);
  }
});
test('volume and a little noise do not matter', () => {
  const part = songs[1].slice(20 * SR, 24 * SR), hit = findPlace(prints(mix(part.map((v) => v * 0.2), noise(4, 0.0012, 5))), library)!; expect(hit.id).toBe('s1'); expect(Math.abs(hit.at - 20)).toBeLessThan(PRINT_HOP_S);
});
test('another song, silence and too little sound find nothing', () => {
  expect(findPlace(prints(tune(99, 5)), library)).toBeNull(); expect(findPlace(prints(new Float32Array(5 * SR)), library)).toBeNull(); expect(findPlace(prints(songs[0].subarray(0, SR)), library)).toBeNull(); expect(findPlace(new Uint32Array(0), library)).toBeNull();
});
test('tells whether two stretches are the same sound', () => {
  const a = library[0].prints, b = library[1].prints; expect(differs(a.subarray(100, 164), a.subarray(100, 164))).toBe(0); expect(differs(a.subarray(100, 164), b.subarray(100, 164))!).toBeGreaterThan(0.4); expect(differs(new Uint32Array(64), a.subarray(0, 64))).toBeNull();
});
test('three hundred songs are searched in under 80 ms', () => {
  const r = random(4), many: Printed[] = Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, from: 0, prints: Uint32Array.from({ length: 5200 }, () => ((r() + 1) * 2 ** 31) >>> 0) })), q = prints(songs[0].subarray(0, 4 * SR));
  findPlace(q, many); const t = performance.now(); expect(findPlace(q, [...many, library[0]])!.id).toBe('s0'); expect(performance.now() - t).toBeLessThan(80);
});
