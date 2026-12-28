/**
 * Best path through `k` states, given log scores row by row and a fixed cost for changing state (ported from P6).
 * `firstState` fixes where the path begins.
 */
export function viterbi(scores: Float32Array, k: number, switchPenalty: number, firstState?: number): Int32Array {
  const n = scores.length / k, path = new Int32Array(n), back = new Int32Array(n * k);
  if (n === 0) return path;
  let delta = Float64Array.from({ length: k }, (_, s) => (firstState === undefined || s === firstState ? scores[s] : -1e12));
  const best = (d: Float64Array): number => { let b = 0; for (let s = 1; s < k; s++) if (d[s] > d[b]) b = s; return b; };
  for (let t = 1; t < n; t++) {
    const from = best(delta), jump = delta[from] - switchPenalty, next = new Float64Array(k);
    for (let s = 0; s < k; s++) {
      const stay = delta[s] >= jump;
      back[t * k + s] = stay ? s : from;
      next[s] = (stay ? delta[s] : jump) + scores[t * k + s];
    }
    delta = next;
  }
  path[n - 1] = best(delta);
  for (let t = n - 1; t > 0; t--) path[t - 1] = back[t * k + path[t]];
  return path;
}
