export interface Action { do: 'start' | 'stop'; tabId: number }
export type MediaEventName = 'play' | 'pause' | 'seek' | 'loop';
interface Saved { activeTab: number | null; epoch: number }

/** Which tab is being heard, and which stretch of audio we are in. No browser calls, so it can be saved and restored. */
export class Session {
  #tab: number | null;
  #epoch: number;

  constructor(saved?: Saved) { this.#tab = saved?.activeTab ?? null; this.#epoch = saved?.epoch ?? 0; }

  get activeTab(): number | null { return this.#tab; }
  /** Rises on every start and seek. Anything tagged with an older number is out of date. */
  get epoch(): number { return this.#epoch; }

  onToolbarClick(tabId: number): Action[] {
    const before = this.#tab, actions: Action[] = before === null ? [] : this.onTabGone(before);
    if (before === tabId) return actions;
    this.#tab = tabId;
    this.#epoch++;
    return [...actions, { do: 'start', tabId }];
  }

  onTabGone(tabId: number): Action[] {
    if (this.#tab !== tabId) return [];
    this.#tab = null;
    return [{ do: 'stop', tabId }];
  }

  onMedia(event: MediaEventName): void { if (event === 'seek') this.#epoch++; }

  toJSON(): Saved { return { activeTab: this.#tab, epoch: this.#epoch }; }
}
