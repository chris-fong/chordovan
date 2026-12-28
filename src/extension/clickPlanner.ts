import type { BeatInBar } from '../analysis/rhythm.ts';

/** One click: the wall-clock time in ms at which it must be heard, and whether it is beat 1. */
export interface Click { wall: number; first: boolean }
export interface Plan { drop: boolean; clicks: Click[] }

const JUMP_S = 0.05, EASE = 0.1, SAME_BEAT_S = 0.1, PAST_S = 0.02;

/**
 * Turns the beats ahead into clicks at exact times. The player's own clock is read many times a second and jitters by some
 * milliseconds, so it is eased; a skip, a pause or another speed takes back whatever was planned.
 */
export class ClickPlanner {
  #anchor: { wall: number; sec: number; rate: number } | null = null;
  #planned = -Infinity;

  /** Off, or paused. */
  stop(): Plan { const drop = this.#anchor !== null; this.#anchor = null; this.#planned = -Infinity; return { drop, clicks: [] }; }

  /** `sec` is the place in the song being heard at `wall`; clicks are planned for the next `ahead` seconds. */
  plan(sec: number, wall: number, rate: number, beats: BeatInBar[], ahead: number): Plan {
    let drop = false;
    const a = this.#anchor, off = a ? sec - (a.sec + ((wall - a.wall) / 1000) * a.rate) : Infinity;
    if (!a || a.rate !== rate || Math.abs(off) > JUMP_S) { drop = a !== null; this.#anchor = { wall, sec, rate }; this.#planned = sec - PAST_S; }
    else this.#anchor = { wall, sec: sec - off * (1 - EASE), rate };
    const now = this.#anchor!, clicks: Click[] = [];
    for (const b of beats) {
      if (b.t <= this.#planned + (this.#planned > now.sec ? SAME_BEAT_S : 0) || b.t > now.sec + ahead * rate) continue;
      clicks.push({ wall: wall + ((b.t - now.sec) / rate) * 1000, first: b.at === 0 }); this.#planned = b.t;
    }
    return { drop, clicks };
  }
}
