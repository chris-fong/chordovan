import { firstPlaying } from './mediaWatch.ts';
import { type FromPage, LOADED, LONGEST_SONG_S, type Status, type ToPage, type WholeSong } from './messages.ts';
import type { FromTap, ToTap } from './tapMessages.ts';

const ANSWER_MS = 700, LOOK_MS = 100, PIECE = 3e6, MOST_BYTES = 80e6, START_S = 1.5;

/** Bytes as text, which is all that messages between parts of an extension can carry. */
export function toBase64(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }

export interface FollowerHandlers {
  send(m: FromPage): void; status(s: Status): void; share(n: number): void;
  /** The song now in the player, or null while there is none to show. */
  song(s: WholeSong | null): void;
  /** Nothing on this page can be read beforehand. */
  live(): void;
}

/**
 * Gets every song in the page's player read from end to end before it is played: YouTube through its own player, plain sound
 * files by loading them. While a song is being read the player rests, and then goes on where it was.
 */
export class SongFollower {
  readonly #on: FollowerHandlers;
  readonly #youtube = /(^|\.)youtube\.com$/.test(location.hostname);
  #media: HTMLMediaElement | null = null;
  #key: string | null = null;
  #title = '';
  #song: WholeSong | null = null;
  #stage: 'none' | 'asking' | 'reading' | 'ready' = 'none';
  #advert = false;
  #resume = false;                              // was playing when the reading began
  #answered = false;
  #over = false;
  #timer = 0;

  constructor(on: FollowerHandlers) { this.#on = on; }

  get media(): HTMLMediaElement | null { return this.#media; }

  start(): void {
    this.#on.status('idle');
    this.#timer = window.setInterval(() => this.#look(), LOOK_MS);
    if (!this.#youtube) { this.#file(); return; }
    addEventListener('message', this.#tap);
    this.#tell({ to: 'chord-tap', type: 'look' });
    setTimeout(() => { if (!this.#answered && !this.#over) { this.stop(); this.#on.status('refresh'); } }, ANSWER_MS);      // the page was opened before the extension was there
  }

  stop(): void {
    if (this.#over) return;
    this.#over = true;
    clearInterval(this.#timer); removeEventListener('message', this.#tap);
    this.#wake();
  }

  hear(m: ToPage): void {
    if (this.#over || !('key' in m) || m.type === 'news' || m.key !== this.#key) return;
    if (m.type === 'share') this.#on.share(m.share);
    else if (m.type === 'song') { if (m.song) this.#show(m.song); else this.#goLive(); }
    else if (m.type === 'found') { if (m.song) this.#show(m.song); else this.#read(); }
  }

  /** The panel's state follows the player. */
  #look(): void {
    if (!this.#youtube) { const m = firstPlaying(document); if (m && (m !== this.#media || (this.#key !== null && this.#key !== fileKey(m)))) this.#file(); }
    const m = this.#media;
    if (this.#stage === 'reading') { if (m && !m.paused && !this.#advert) { this.#resume = true; m.pause(); } this.#on.status(this.#advert ? 'advert' : 'reading'); return; }
    this.#on.status(this.#advert ? 'advert' : this.#stage !== 'ready' ? (this.#key ? 'reading' : 'idle') : m?.paused ? 'paused' : 'playing');
  }

  readonly #tap = (e: MessageEvent<FromTap>): void => {
    if (e.source !== window || e.data?.from !== 'chord-tap') return;
    const m = e.data;
    this.#answered = true;
    if (m.type === 'song') {
      this.#advert = m.advert;
      if (m.advert) return;
      if (m.key === this.#key) return;
      this.#forget();
      if (!m.key) return;
      this.#media = document.querySelector<HTMLVideoElement>('#movie_player video');
      if (m.length > LONGEST_SONG_S) this.#goLive(); else this.#ask(m.key, m.title);
      return;
    }
    if (m.key !== this.#key || this.#stage !== 'reading') return;
    if (m.type === 'share') this.#on.share(LOADED * m.share);
    else if (m.type === 'sound') this.#hand(m.runs, false);
    else if (m.why === 'refresh') { this.stop(); this.#on.status('refresh'); } else this.#goLive();
  };

  /** A page with a plain sound file. */
  #file(): void {
    const m = firstPlaying(document) ?? document.querySelector<HTMLMediaElement>('audio[src], video[src]');
    this.#forget(); this.#media = m;
    if (!m || !m.currentSrc) { this.#goLive(); return; }
    if (!Number.isFinite(m.duration) || m.duration > LONGEST_SONG_S) { this.#goLive(); return; }
    this.#ask(fileKey(m), document.title);
  }

  #ask(key: string, title: string): void { this.#key = key; this.#title = title; this.#stage = 'asking'; this.#on.send({ type: 'find', key, title }); }

  #read(): void {
    const m = this.#media, key = this.#key!;
    if (!m) { this.#goLive(); return; }
    this.#stage = 'reading'; this.#resume = !m.paused; this.#on.share(0);
    if (!this.#advert) m.pause();
    if (this.#youtube) { this.#on.send({ type: 'hush', on: true }); this.#tell({ to: 'chord-tap', type: 'read', key }); return; }
    load(m.currentSrc).then((b) => { if (key === this.#key) this.#hand([b], true); }, () => { if (key === this.#key) this.#goLive(); });
  }

  #hand(runs: Uint8Array[], whole: boolean): void {
    const key = this.#key!;
    runs.forEach((r, run) => { for (let at = 0; at < r.length; at += PIECE) this.#on.send({ type: 'piece', key, title: this.#title, run, whole, data: toBase64(r.subarray(at, at + PIECE)), last: run === runs.length - 1 && at + PIECE >= r.length }); });
    this.#on.share(LOADED);
  }

  #show(song: WholeSong): void { this.#song = song; this.#stage = 'ready'; this.#on.song(song); this.#wake(); this.#look(); }

  /** Gives the player back as it was. */
  #wake(): void {
    if (this.#youtube) this.#on.send({ type: 'hush', on: false });
    if (!this.#resume || !this.#media) return;
    this.#resume = false;
    if (this.#media.currentTime < START_S) this.#media.currentTime = 0;
    void this.#media.play().catch(() => {});
  }

  #forget(): void { this.#key = null; if (this.#song) this.#on.song(null); this.#song = null; this.#stage = 'none'; }
  #goLive(): void { this.stop(); this.#on.live(); }
  #tell(m: ToTap): void { window.postMessage(m, location.origin); }
}

const fileKey = (m: HTMLMediaElement): string => `file:${m.currentSrc.split(/[?#]/)[0]}`;
async function load(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || +(r.headers.get('content-length') ?? 0) > MOST_BYTES) throw new Error('cannot be loaded');
  return new Uint8Array(await r.arrayBuffer());
}
