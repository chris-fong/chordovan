export interface Peak { freq: number; amp: number }

// A held tone under a Hann window always gives a peak of about this sharpness (second difference of the log spectrum)
const TONE_CURVE = -1.5, CURVE_RANGE = 1.45;

/**
 * Tones in a Hann-windowed spectrum, above `floorDb` relative to the strongest. A parabola fitted to the log spectrum
 * gives the exact place. Peaks too sharp or too blunt to be a held tone are dropped; `pad` is the zero-padding factor.
 */
export function findPeaks(mag: Float32Array, sr: number, nfft: number, floorDb = -50, pad = 1): Peak[] {
  let top = 0;
  for (const m of mag) if (m > top) top = m;
  const floor = Math.max(top * 10 ** (floorDb / 20), 1e-9), out: Peak[] = [];
  for (let k = 1; k < mag.length - 1; k++) {
    if (mag[k] <= floor || mag[k] <= mag[k - 1] || mag[k] < mag[k + 1]) continue;
    const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(mag[k]), c = Math.log(mag[k + 1] + 1e-12), curve = a - 2 * b + c, d = (a - c) / (2 * curve), like = (curve * pad * pad) / TONE_CURVE;
    if (like > CURVE_RANGE || like < 1 / CURVE_RANGE) continue;
    out.push({ freq: ((k + d) * sr) / nfft, amp: Math.exp(b - ((a - c) * d) / 4) });
  }
  return out;
}

/** Keeps peaks that last, which are notes, and drops ones that do not, which are mostly drums. */
export class SteadyPeaks {
  readonly #minFrames: number;
  readonly #ratio: number;
  #tracks: { freq: number; age: number }[] = [];

  constructor(minFrames = 3, maxJumpCents = 50) { this.#minFrames = minFrames; this.#ratio = 2 ** (maxJumpCents / 1200); }

  push(peaks: Peak[]): Peak[] {
    const free = new Set(this.#tracks), next: { freq: number; age: number }[] = [], out: Peak[] = [];
    for (const p of [...peaks].sort((a, b) => b.amp - a.amp)) {
      let best: { freq: number; age: number } | null = null, distance = this.#ratio;
      for (const t of free) { const d = Math.max(t.freq / p.freq, p.freq / t.freq); if (d <= distance) { best = t; distance = d; } }
      if (best) free.delete(best);
      const age = (best?.age ?? 0) + 1;
      next.push({ freq: p.freq, age });
      if (age >= this.#minFrames) out.push(p);
    }
    this.#tracks = next;
    return out;
  }
}
