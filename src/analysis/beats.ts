const SLOWEST = 48, FASTEST = 235, ZONE = 3, REST = 13, DRIFT_COST = 60, JUMP_COST = 9, USUAL_BPM = 115, USUAL_SPREAD = 0.8, PRIOR = 0.35, HISTORY_S = 12;

/**
 * Follows tempo and place in the beat together. Every pairing of the two is scored on every frame; tempo may drift a
 * little at each beat at a small cost, or jump anywhere at a larger one.
 */
export class BeatTracker {
  readonly #rate: number;
  readonly #periods: number[] = [];
  readonly #rings: Float64Array[];
  readonly #heads: Int32Array;
  readonly #move: Float64Array;
  readonly #prior: Float64Array;
  readonly #from: Uint8Array[] = [];           // for each recent frame: which tempo led into a beat of each tempo
  #frame = 0;

  constructor(rate: number) {
    this.#rate = rate;
    for (let p = Math.round((60 * rate) / FASTEST); p <= Math.round((60 * rate) / SLOWEST); p++) this.#periods.push(p);
    const n = this.#periods.length;
    this.#rings = this.#periods.map((p) => new Float64Array(p));
    this.#heads = new Int32Array(n);
    this.#move = new Float64Array(n * n);
    this.#periods.forEach((a, i) => this.#periods.forEach((b, j) => { this.#move[i * n + j] = -Math.min(DRIFT_COST * Math.abs(b / a - 1), JUMP_COST); }));
    this.#prior = Float64Array.from(this.#periods, (p) => -PRIOR * (Math.log2((60 * rate) / p / USUAL_BPM) / USUAL_SPREAD) ** 2);
  }

  /** `strength` is how much this frame looks like a beat, 0 to 1. */
  push(strength: number): void {
    const n = this.#periods.length, ends = new Float64Array(n), from = new Uint8Array(n);
    const a = Math.min(0.98, Math.max(0.01, strength)), on = Math.log(a), off = Math.log((1 - a) / REST), gain = on - off;
    let top = -Infinity;
    for (let i = 0; i < n; i++) { const p = this.#periods[i]; this.#heads[i] = (this.#heads[i] + 1) % p; ends[i] = this.#rings[i][this.#heads[i]]; }
    for (let j = 0; j < n; j++) {
      let best = -Infinity, arg = 0;
      for (let i = 0; i < n; i++) { const v = ends[i] + this.#move[i * n + j]; if (v > best) { best = v; arg = i; } }
      this.#rings[j][this.#heads[j]] = best + this.#prior[j]; from[j] = arg;
    }
    for (let i = 0; i < n; i++) {
      const p = this.#periods[i], ring = this.#rings[i];
      for (let k = 0; k < ZONE; k++) ring[(this.#heads[i] - k + p) % p] += gain;
      for (const v of ring) if (v > top) top = v;
    }
    for (const ring of this.#rings) for (let k = 0; k < ring.length; k++) ring[k] -= top;
    this.#from.push(from);
    if (this.#from.length > HISTORY_S * this.#rate) this.#from.shift();
    this.#frame++;
  }

  /** Frames on which beats fell, oldest first, as far back as the history goes. */
  decode(): number[] {
    let period = 0, start = 0, top = -Infinity;
    this.#rings.forEach((ring, i) => { for (let k = 0; k < ring.length; k++) { const v = ring[(this.#heads[i] - k + ring.length) % ring.length]; if (v > top) { top = v; period = i; start = this.#frame - 1 - k; } } });
    const oldest = this.#frame - this.#from.length, out: number[] = [];
    while (start >= oldest) { out.push(start); period = this.#from[start - oldest][period]; start -= this.#periods[period]; }
    return out.reverse();
  }
}
