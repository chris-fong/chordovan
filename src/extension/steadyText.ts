/** A label that changes only when the new value has lasted for a while. The first value shows at once. Times are in ms. */
export class SteadyText {
  readonly #lastMs: number;
  #shown = '';
  #next = '';
  #since = 0;
  constructor(lastMs: number) { this.#lastMs = lastMs; }

  take(value: string, now: number): string {
    if (value === this.#shown || !this.#shown) { this.#shown = this.#next = value; return value; }
    if (value !== this.#next) { this.#next = value; this.#since = now; }
    if (now - this.#since >= this.#lastMs) this.#shown = value;
    return this.#shown;
  }
  /** Shows a value at once. */
  set(value: string): string { return (this.#shown = this.#next = value); }
  clear(): void { this.#shown = this.#next = ''; }
}
