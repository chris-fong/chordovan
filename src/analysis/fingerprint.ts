import { CHROMA_HOP } from './chroma.ts';
import { CQT_SR } from './cqt.ts';

const BANDS = 33, LOW_HZ = 300, HIGH_HZ = 2000, QUIET_DB = -60, SILENT = 0;
const LOOK = 60, LEAST = 40, PROBE = 12, PROBE_LIMIT = 0.4, EARLY_BITS = 42, SAME = 0.32;
/** Seconds between two prints. */
export const PRINT_HOP_S = CHROMA_HOP / CQT_SR;

/** A stretch of prints. `from` is the time of its first print, in the song's own seconds. */
export interface Printed { id: string; prints: Uint32Array; from: number }
export interface Place { id: string; at: number; differs: number }

/**
 * Turns sound into 32 bits a moment, for recognising a recording heard before (after Haitsma and Kalker): each bit says
 * whether the step between two neighbouring bands is growing or shrinking. Volume and compression hardly change that.
 */
export class Printer {
  readonly #edges: number[];
  #before = new Float64Array(BANDS);
  constructor(sr: number, fftSize: number) { this.#edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round((LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / BANDS) * fftSize) / sr)); }

  /** 0 stands for silence. */
  push(mag: ArrayLike<number>, levelDb: number): number {
    const now = new Float64Array(BANDS), before = this.#before;
    for (let b = 0; b < BANDS; b++) for (let k = this.#edges[b]; k < this.#edges[b + 1]; k++) now[b] += mag[k] * mag[k];
    this.#before = now;
    if (levelDb < QUIET_DB) return SILENT;
    let bits = 0;
    for (let b = 0; b < BANDS - 1; b++) bits = (bits << 1) | +(now[b] - now[b + 1] > before[b] - before[b + 1]);
    return bits >>> 0 || 1;
  }
}

const ones = (v: number): number => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** Share of bits that differ, near 0.5 for different sound. Null when there is too little sound to tell. */
export function differs(a: Uint32Array, b: Uint32Array, least = LEAST): number | null {
  let bits = 0, n = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== SILENT && b[i] !== SILENT) { bits += ones(a[i] ^ b[i]); n++; }
  return n >= least ? bits / (32 * n) : null;
}

/** Where the start of `heard` lies in one of the songs, judged by its last three seconds, or null. */
export function findPlace(heard: Uint32Array, songs: Printed[]): Place | null {
  const skip = Math.max(0, heard.length - LOOK), q = heard.subarray(skip), sound = [...q.keys()].filter((i) => q[i] !== SILENT);
  if (sound.length < LEAST) return null;
  // a dozen moments spread over the stretch rule out nearly every place at once; three of them rule out most
  const at = Int32Array.from({ length: PROBE }, (_, i) => sound[Math.floor((((i * 5) % PROBE) * sound.length) / PROBE)]), want = Int32Array.from(at, (i) => q[i]), limit = PROBE_LIMIT * 32 * PROBE;
  const [a, b, c] = at, [wa, wb, wc] = want;
  let best: Place | null = null;
  for (const s of songs) for (let p = 0, end = s.prints.length - q.length, prints = s.prints; p <= end; p++) {
    let bits = ones(wa ^ prints[p + a]) + ones(wb ^ prints[p + b]) + ones(wc ^ prints[p + c]);
    if (bits > EARLY_BITS) continue;
    for (let i = 3; i < PROBE; i++) bits += ones(want[i] ^ prints[p + at[i]]);
    if (bits > limit) continue;
    const d = differs(q, s.prints.subarray(p, p + q.length));
    if (d !== null && d <= SAME && (!best || d < best.differs)) best = { id: s.id, at: s.from + (p - skip) * PRINT_HOP_S, differs: d };
  }
  return best;
}
