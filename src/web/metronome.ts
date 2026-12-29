import type { BeatInBar } from '../analysis/rhythm.ts';
import { Clicker } from '../audio/clicker.ts';
import { ClickPlanner } from '../extension/clickPlanner.ts';
import { countIn } from '../extension/countIn.ts';

const PLAN_MS = 25, PLAN_S = 0.6, PLAN_HIDDEN_S = 2.5, READY_MS = 200, STARTS_MS = 60;
export interface Place { sec: number; rate: number; beats: BeatInBar[] }

/** Clicks along with the song, and counts it in. */
export class Metronome {
  readonly #planner = new ClickPlanner();
  readonly #place: () => Place | null;
  #clicker: Clicker | null = null;
  #timer = 0;
  #count = 0;
  #counted = -Infinity;                         // beats up to here were clicked by the count
  #volume = 0.6;

  /** `place` is what is being heard, or null while nothing is. */
  constructor(place: () => Place | null) { this.#place = place; }

  set volume(v: number) { this.#volume = v; this.#clicker?.play([], false, v); }
  /** Lets a new volume be heard once. */
  sample(): void { if (this.#timer && this.#place()) return; (this.#clicker ??= new Clicker()).play([{ wall: Date.now() + 30, first: true }], false, this.#volume); }

  set on(on: boolean) {
    clearInterval(this.#timer); this.#timer = 0; this.#planner.stop();
    if (!on) { this.#clicker?.play([], true, this.#volume); return; }
    this.#clicker ??= new Clicker(); this.#timer = window.setInterval(() => this.#plan(), PLAN_MS);
  }

  #plan(): void {
    if (this.#count) return;
    const p = this.#place(), { drop, clicks } = p ? this.#planner.plan(p.sec, Date.now(), p.rate, p.beats.filter((b) => b.t > this.#counted), document.hidden ? PLAN_HIDDEN_S : PLAN_S) : this.#planner.stop();
    if (drop || clicks.length) this.#clicker?.play(clicks, drop, this.#volume);
  }

  get counting(): boolean { return this.#count !== 0; }
  /** Counts `n` beats to the beat at or before `sec`, and calls `start` when the song has to come in. Returns where that is, or null if there is nothing to count by. */
  count(beats: BeatInBar[], sec: number, rate: number, n: number, start: () => void): number | null {
    const c = countIn(beats, sec, n);
    if (!c) return null;
    this.stop(); this.#planner.stop();
    const at = Date.now() + READY_MS + (c.lengthS * 1000) / rate;
    (this.#clicker ??= new Clicker()).play(c.clicks.map(({ before, first }) => ({ wall: at - (before * 1000) / rate, first })), true, this.#volume);
    this.#count = window.setTimeout(() => { this.#count = 0; this.#counted = c.from + 0.1; setTimeout(() => { this.#counted = -Infinity; }, 1500); start(); }, at - Date.now() - STARTS_MS);
    return c.from;
  }
  /** Gives up a count. */
  stop(): void { if (!this.#count) return; clearTimeout(this.#count); this.#count = 0; this.#clicker?.play([], true, this.#volume); }
}
