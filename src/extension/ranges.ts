export type Range = [from: number, to: number];
const TOUCH_S = 0.15;

/** Adds stretches to a sorted list of stretches, joining those that touch. */
export function join(known: Range[], more: Range[]): Range[] {
  const out: Range[] = [];
  for (const [a, z] of [...known, ...more].sort((p, q) => p[0] - q[0])) { const last = out.at(-1); if (last && a <= last[1] + TOUCH_S) last[1] = Math.max(last[1], z); else out.push([a, z]); }
  return out;
}

/** Where the first missing part starts, or null when everything up to `length` is there. */
export function firstGap(known: Range[], length: number, slack = 0.4): number | null {
  let at = 0;
  for (const [a, z] of known) { if (a > at + slack) break; at = Math.max(at, z); }
  return at >= length - slack ? null : at;
}
