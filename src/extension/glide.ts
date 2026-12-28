const RESPONSE_S = 0.25, REST_PX = 0.4, STEPS = 4, LONGEST_S = 0.032;

/** Scrolls a box to a place with a spring that never overshoots, can be sent elsewhere on the way, and lets go at once when the user scrolls. */
export class Glide {
  readonly #box: HTMLElement;
  readonly #axis: 'scrollLeft' | 'scrollTop';
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)');
  #frame = 0;
  #at = 0;
  #speed = 0;
  #to = 0;
  constructor(box: HTMLElement, axis: 'scrollLeft' | 'scrollTop') { this.#box = box; this.#axis = axis; }

  get moving(): boolean { return this.#frame !== 0; }
  /** Where it is, or is heading. */
  get target(): number { return this.moving ? this.#to : this.#box[this.#axis]; }
  stop(): void { cancelAnimationFrame(this.#frame); this.#frame = 0; this.#speed = 0; }

  to(target: number, now = false): void {
    const most = this.#axis === 'scrollLeft' ? this.#box.scrollWidth - this.#box.clientWidth : this.#box.scrollHeight - this.#box.clientHeight;
    this.#to = Math.max(0, Math.min(most, target));
    if (now || this.#still.matches) { this.stop(); this.#box[this.#axis] = this.#to; return; }
    if (this.moving) return;                                          // on its way already: only the goal has moved
    this.#at = this.#box[this.#axis];
    // from far away the way itself says nothing: start one view from the goal
    const view = this.#axis === 'scrollLeft' ? this.#box.clientWidth : this.#box.clientHeight, off = this.#at - this.#to;
    if (Math.abs(off) > view) this.#box[this.#axis] = this.#at = this.#to + Math.sign(off) * view;
    let last = performance.now();
    const step = (t: number): void => {
      const dt = Math.min(LONGEST_S, Math.max(0, t - last) / 1000) / STEPS, w = (2 * Math.PI) / RESPONSE_S; last = t;
      for (let i = 0; i < STEPS; i++) { this.#speed += (w * w * (this.#to - this.#at) - 2 * w * this.#speed) * dt; this.#at += this.#speed * dt; }
      if (Math.abs(this.#to - this.#at) < REST_PX && Math.abs(this.#speed) < 10) { this.stop(); this.#box[this.#axis] = this.#to; return; }
      this.#box[this.#axis] = this.#at; this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }
}

const LOOKS_MS = 4000;
/** Whether a view follows the song, or the user is looking elsewhere in it. */
export class Following {
  #until = -Infinity;
  /** The user has scrolled. */
  look(now: number): void { this.#until = now + LOOKS_MS; }
  back(): void { this.#until = -Infinity; }
  /** Looking ends a few seconds after the last scroll, but never while the song is paused. */
  follows(now: number, paused: boolean): boolean { if (this.#until > -Infinity && (paused || now < this.#until)) return false; this.#until = -Infinity; return true; }
}
