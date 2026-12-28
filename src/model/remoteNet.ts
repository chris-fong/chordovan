import type { ChordModel, ModelFrames } from './models.ts';

export type ToNet = { type: 'load'; net: number } | { type: 'run'; id: number; cqt: Float32Array; frames: number };
/** A network that could not be loaded reports so on every run. */
export type FromNet = { id: number; out: ModelFrames } | { id: number; error: string };
/** The part of a Worker used here. */
export interface NetPort { postMessage(m: ToNet): void; onmessage: ((e: { data: FromNet }) => void) | null; onerror: ((e: { message: string }) => void) | null }

/** One network in a worker of its own, so that all five run side by side. */
export class RemoteNet implements ChordModel {
  readonly #port: NetPort;
  readonly #limitMs: number;
  readonly #waiting = new Map<number, { done: (m: ModelFrames) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  #id = 0;
  #dead: Error | null = null;

  constructor(port: NetPort, net: number, limitMs = 20_000) {
    this.#port = port; this.#limitMs = limitMs;
    port.onmessage = ({ data }) => this.#settle(data.id, 'out' in data ? data.out : new Error(data.error));
    port.onerror = (e) => { this.#dead = new Error(e.message || 'a network stopped'); for (const id of [...this.#waiting.keys()]) this.#settle(id, this.#dead); };
    port.postMessage({ type: 'load', net });
  }

  run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    if (this.#dead) return Promise.reject(this.#dead);
    return new Promise((done, fail) => {
      const id = this.#id++;
      this.#waiting.set(id, { done, fail, timer: setTimeout(() => this.#settle(id, new Error('no answer from a network')), this.#limitMs) });
      this.#port.postMessage({ type: 'run', id, cqt, frames });
    });
  }

  #settle(id: number, result: ModelFrames | Error): void {
    const w = this.#waiting.get(id);
    if (!w) return;
    this.#waiting.delete(id); clearTimeout(w.timer);
    if (result instanceof Error) w.fail(result); else w.done(result);
  }
}
