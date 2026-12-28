// Repeatable test music
import { random } from './fixtures.ts';

export const SR = 22050;
export const hz = (midi: number, cents = 0): number => 440 * 2 ** ((midi - 69 + cents / 100) / 12);

/** A plucked note with falling harmonics. */
export function note(midi: number, seconds: number, { sr = SR, cents = 0, harmonics = 8, rolloff = 0.75, decay = 1, amp = 0.1, first = 1 } = {}): Float32Array {
  const out = new Float32Array(Math.round(seconds * sr)), f = hz(midi, cents);
  for (let h = 1; h <= harmonics && h * f < 0.45 * sr; h++) {
    const a = amp * rolloff ** (h - 1) * (h === 1 ? first : 1), phase = h * h * 0.7, tau = decay / (1 + 0.6 * (h - 1)), w = (2 * Math.PI * h * f) / sr;
    for (let i = 0; i < out.length; i++) out[i] += a * (1 - Math.exp(-i / (0.004 * sr))) * Math.exp(-i / (tau * sr)) * Math.sin(w * i + phase);
  }
  return out;
}
export function mix(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map((p) => p.length)));
  for (const p of parts) for (let i = 0; i < p.length; i++) out[i] += p[i];
  return out;
}
export function join(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export function noise(seconds: number, level: number, seed = 1, sr = SR): Float32Array {
  const r = random(seed); return Float32Array.from({ length: Math.round(seconds * sr) }, () => level * Math.sqrt(3) * r());
}
export const chord = (midis: number[], seconds: number, options = {}): Float32Array => mix(...midis.map((m) => note(m, seconds, options)));
