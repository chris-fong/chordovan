import { readFileSync } from 'node:fs';

interface Entry { file: string; dtype: string; shape: number[] }
const path = (f: string) => new URL(`./fixtures/${f}`, import.meta.url);

export const fixtureIndex = (name: string) => JSON.parse(readFileSync(path(`${name}.json`), 'utf8'));
export function fixture(e: Entry): Float32Array | Int16Array | Int32Array {
  const b = readFileSync(path(e.file)), buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  return e.dtype === '<i2' ? new Int16Array(buffer) : e.dtype === '<i4' ? new Int32Array(buffer) : new Float32Array(buffer);
}
export const toFloat = (x: ArrayLike<number>): Float32Array => Float32Array.from(x, (v) => v / 32768);
export const sine = (hz: number, sr: number, seconds: number, amp = 0.5): Float32Array =>
  Float32Array.from({ length: Math.round(sr * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));
export const rms = (x: Float32Array): number => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
/** Repeatable noise, -1 to 1. */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
}
