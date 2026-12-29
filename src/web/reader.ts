import type { AboutSong, ToWorker } from '../extension/worker.ts';
import type { Fault, News, WholeSong } from '../extension/messages.ts';

type Told = News | Fault | AboutSong;
interface Reading { key: string; share(n: number): void; song(s: WholeSong | null): void }

/** The analysis, in workers of its own: the same one the extension uses. It starts when first needed. */
export class Reader {
  #worker: Worker | null = null;
  #reading: Reading | null = null;
  readonly #asked = new Map<string, (s: WholeSong | null) => void>();
  /** Hears what the live analysis says. */
  live: ((m: News | Fault) => void) | null = null;

  #get(): Worker {
    if (this.#worker) return this.#worker;
    const w = this.#worker = new Worker(new URL('worker.js', document.baseURI), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<Told>) => this.#hear(data);
    w.onerror = (e) => { console.error('reader:', e.message); const r = this.#reading; this.restart(); r?.song(null); };
    this.tell({ type: 'remember', on: true });
    return w;
  }

  /** Loads the networks, so that the first song does not wait for them. */
  warm(): void { this.#get(); }
  tell(m: ToWorker, transfer: Transferable[] = []): void { this.#get().postMessage(m, transfer); }

  /** The chart of a song read before, if there is one. */
  find(key: string): Promise<WholeSong | null> { return new Promise((done) => { this.#asked.set(key, done); this.tell({ type: 'find', key }); }); }

  /** Reads a song; `song` is called with the first look, and again with the corrected one. Uses up `x`. */
  read(title: string, x: Float32Array, r: Reading): void { this.#reading = r; this.tell({ type: 'read', key: r.key, title, x }, [x.buffer as ArrayBuffer]); }
  /** Another song is wanted: whatever is still being read may finish, but is no longer shown. */
  leave(): void { this.#reading = null; }

  #hear(m: Told): void {
    if (m.type === 'news' || m.type === 'fault') { this.live?.(m); return; }
    if (m.type === 'found') { this.#asked.get(m.key)?.(m.song); this.#asked.delete(m.key); return; }
    if (m.key !== this.#reading?.key) return;
    if (m.type === 'share') this.#reading.share(m.share); else if (m.type === 'song') this.#reading.song(m.song);
  }

  /** Begins afresh: songs that were deleted must be forgotten here too. */
  restart(): void { this.#worker?.terminate(); this.#worker = null; this.#reading = null; for (const done of this.#asked.values()) done(null); this.#asked.clear(); }
}
