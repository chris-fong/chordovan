import { describe, expect, it } from 'vitest';
import { BassMeter } from '../../src/analysis/bassMeter.ts';

const SR = 22050, hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const E = 4, G_SHARP = 8, B = 11;
/** Notes with their octave above, one after another, and if wanted a kick drum on every half second. */
function sound(parts: { notes: number[]; sec: number }[], kick = 0): Float32Array {
  const out = new Float32Array(Math.round(parts.reduce((s, p) => s + p.sec, 0) * SR));
  let at = 0;
  for (const { notes, sec } of parts) { for (let i = 0; i < sec * SR; i++) for (const m of notes) out[at + i] += 0.1 * Math.sin((2 * Math.PI * hz(m) * i) / SR) + 0.05 * Math.sin((4 * Math.PI * hz(m) * i) / SR); at += Math.round(sec * SR); }
  if (kick) for (let k = 0; k < out.length; k++) { const t = (k / SR) % 0.5; out[k] += kick * Math.exp(-t / 0.05) * Math.sin(2 * Math.PI * 55 * t); }
  return out;
}

describe('BassMeter', () => {
  it('says by how much one note is louder than another down low', () => {
    const m = new BassMeter(sound([{ notes: [32], sec: 3 }]));
    expect(m.louder(G_SHARP, E, 0, 3)).toBeGreaterThan(10); expect(m.louder(E, G_SHARP, 0, 3)).toBeLessThan(-10);
  });
  it('hears a single beat', () => {
    const m = new BassMeter(sound([{ notes: [28], sec: 1.5 }, { notes: [32], sec: 0.375 }, { notes: [28], sec: 1.5 }]));
    expect(m.louder(G_SHARP, E, 1.5, 1.875)).toBeGreaterThan(5); expect(m.louder(G_SHARP, E, 0, 1.5)).toBeLessThan(-10);
  });
  it('is not taken in by a kick drum near the note', () => { expect(new BassMeter(sound([{ notes: [40], sec: 4 }], 0.3)).louder(G_SHARP, E, 0, 4)).toBeLessThan(-3); });
  it('follows the tuning of the song', () => { const low = 2 ** (-40 / 1200), x = new Float32Array(3 * SR); for (let i = 0; i < x.length; i++) x[i] = 0.1 * Math.sin((2 * Math.PI * hz(35) * low * i) / SR) + 0.05 * Math.sin((4 * Math.PI * hz(35) * low * i) / SR); expect(new BassMeter(x, -40).louder(B, 10, 0, 3)).toBeGreaterThan(6); });
  it('has no opinion about silence, nor about a time outside the song', () => { const m = new BassMeter(new Float32Array(SR)); expect(m.louder(E, B, 0, 1)).toBe(0); expect(m.louder(E, B, 5, 6)).toBe(0); expect(new BassMeter(new Float32Array(10)).louder(E, B, 0, 1)).toBe(0); });
});
