import { expect, test } from 'vitest';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import { ClickPlanner, type Click } from '../../src/extension/clickPlanner.ts';

const beats: BeatInBar[] = Array.from({ length: 40 }, (_, i) => ({ t: 1 + i * 0.5, bar: 1 + (i >> 2), at: i % 4, beats: 4, unit: 4 }));
/** Runs the planner as the page would, every 25 ms, and returns what is left standing. `place` gives the song's position at a wall time in ms. */
function run(place: (ms: number) => number | null, ms: number, rate = 1): Click[] {
  const p = new ClickPlanner(); let out: Click[] = [];
  for (let w = 0; w < ms; w += 25) { const s = place(w), plan = s === null ? p.stop() : p.plan(s, w, rate, beats, 0.6); if (plan.drop) out = out.filter((c) => c.wall <= w); out.push(...plan.clicks); }
  return out;
}
const near = (clicks: Click[], want: number[], ms = 4): void => { expect(clicks.map((c) => Math.round(c.wall))).toHaveLength(want.length); clicks.forEach((c, i) => expect(Math.abs(c.wall - want[i]), `${i}`).toBeLessThanOrEqual(ms)); };

test('one click a beat, on the beat, beat 1 marked, though the clock jitters', () => {
  let k = 0; const clicks = run((w) => w / 1000 + [0, 0.009, -0.008, 0.004][k++ % 4], 4000); near(clicks, [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500], 12); expect(clicks.map((c) => c.first)).toEqual([true, false, false, false, true, false, false, false]);
});
test('a pause takes back what was planned, and playing on picks up the count', () => near(run((w) => (w < 1900 ? w / 1000 : w < 3000 ? null : (w - 1100) / 1000), 3700), [1000, 1500, 3100, 3600, 4100]));
test('a skip takes back what was planned', () => near(run((w) => (w < 1400 ? w / 1000 : w / 1000 + 5.2), 2000), [1000, 1800, 2300]));
test('at half speed the clicks are twice as far apart', () => near(run((w) => w / 2000, 3500, 0.5), [2000, 3000, 4000]));
