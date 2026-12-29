import { RealFft } from '../analysis/fft.ts';

/** From E1, a bass's lowest string, to E6. */
export const LOWEST = 28, HIGHEST = 88;
export const COLUMNS_MOST = 1400;
const SIZE = 8192, PER_NOTE = 2, HOP_S = 0.1, RANGE_DB = 42, AT_ONCE = 60;
/** The sound's pitches over time. `level` holds column after column, each from the lowest note up, 0 to 1. */
export interface Spectrum { columns: number; rows: number; perNote: number; level: Float32Array }

/** Runs an FFT along the whole sound. For the eye: the chords are read from finer ones. */
export async function spectrum(x: Float32Array, rate: number): Promise<Spectrum> {
  const rows = (HIGHEST - LOWEST) * PER_NOTE, columns = Math.max(1, Math.min(COLUMNS_MOST, Math.round(x.length / rate / HOP_S))), level = new Float32Array(columns * rows);
  const fft = new RealFft(SIZE), window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)), part = new Float64Array(SIZE);
  const edges = Array.from({ length: rows + 1 }, (_, r) => (440 * 2 ** ((LOWEST + (r - 0.5) / PER_NOTE - 69) / 12) * SIZE) / rate);
  let top = 1e-9;
  for (let c = 0; c < columns; c++) {
    const middle = Math.round(((c + 0.5) * x.length) / columns) - SIZE / 2;
    for (let i = 0; i < SIZE; i++) part[i] = x[middle + i] ?? 0;
    const { re, im } = fft.run(part, 0, window), size = (k: number): number => Math.hypot(re[k], im[k]);
    for (let r = 0; r < rows; r++) {
      // narrow rows lie between two bins; wide ones hold several
      const a = edges[r], z = edges[r + 1], mid = (a + z) / 2, k = Math.floor(mid);
      let v = size(k) + (size(k + 1) - size(k)) * (mid - k);
      for (let q = Math.ceil(a); q < z; q++) v = Math.max(v, size(q));
      level[c * rows + r] = v; top = Math.max(top, v);
    }
    if (c % AT_ONCE === AT_ONCE - 1) await new Promise((r) => setTimeout(r));
  }
  for (let i = 0; i < level.length; i++) level[i] = level[i] > 0 ? Math.max(0, 1 + (20 * Math.log10(level[i] / top)) / RANGE_DB) : 0;
  return { columns, rows, perNote: PER_NOTE, level };
}
