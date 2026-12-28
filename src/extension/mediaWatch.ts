import type { FromPage } from './messages.ts';

const POLL_MS = 100, SMALL_MOVE_S = 0.5, NEAR_END_S = 1;
const EVENTS = ['playing', 'pause', 'ended', 'waiting', 'volumechange', 'emptied', 'seeking'] as const;
const isPlayer = (x: unknown): x is HTMLMediaElement => typeof x === 'object' && x !== null && 'muted' in x && 'currentTime' in x;
const audible = (m: HTMLMediaElement): boolean => !m.paused && !m.ended && !m.muted && m.volume > 0;

/** The player being heard now, if any. */
export const firstPlaying = (doc: Document): HTMLMediaElement | null => [...doc.querySelectorAll<HTMLMediaElement>('video, audio')].find(audible) ?? null;

/**
 * Follows every player on the page that can be heard. Only the last one being paused counts as a pause: a video that ends or
 * is muted lets the buffered sound play out. Sites that hide their player (Spotify) are followed through the page's
 * media-session state. Returns a function that stops watching.
 */
export function watchMedia(doc: Document, nav: Navigator, send: (m: FromPage) => void): () => void {
  const players = new Set<HTMLMediaElement>(), lastTime = new Map<HTMLMediaElement, number>();
  let frozen = false, playing: boolean | null = null, latest: HTMLMediaElement | null = null, heard: HTMLMediaElement[] = [];

  const report = (now: boolean): void => { if (now !== playing) { playing = now; send({ type: 'playing', value: now }); } };
  const freeze = (on: boolean): void => { if (on !== frozen) { frozen = on; send({ type: 'media', event: on ? 'pause' : 'play' }); } };

  const look = (m: HTMLMediaElement): void => { players.add(m); if (audible(m)) latest = m; lastTime.set(m, m.currentTime); };
  /** A loop going round, or a player closing a small gap, carries on by itself; anything else is a skip. */
  const move = (m: HTMLMediaElement): 'loop' | 'seek' | null => {
    const from = lastTime.get(m) ?? -Infinity;
    return m.currentTime < SMALL_MOVE_S && m.duration - from < NEAR_END_S ? 'loop' : Math.abs(m.currentTime - from) >= SMALL_MOVE_S ? 'seek' : null;
  };
  const on = (e: Event): void => {
    const m = e.target;
    if (!isPlayer(m)) return;
    const wasHeard = audible(m) || (frozen && m === latest), known = players.has(m);
    const moved = e.type === 'seeking' && known && wasHeard ? move(m) : null;
    if (moved) send({ type: 'media', event: moved });
    look(m);
    const before = heard;
    heard = [...players].filter(audible);
    if (heard.length) freeze(false);
    else if (e.type === 'pause' && !m.ended && before.includes(m)) { latest = m; freeze(true); }
    report(heard.some((p) => p.readyState >= 3));
  };
  for (const n of EVENTS) doc.addEventListener(n, on, true);

  for (const m of doc.querySelectorAll('video, audio')) if (isPlayer(m) && audible(m)) { look(m); heard.push(m); report(true); }

  const timer = setInterval(() => {
    for (const m of players) { if (m.isConnected || audible(m)) lastTime.set(m, m.currentTime); else { players.delete(m); lastTime.delete(m); } }
    if (latest) return;                                         // a player has been heard, so its own events are the better guide
    const state = nav.mediaSession?.playbackState;
    if (state === 'playing') { freeze(false); report(true); } else if (state === 'paused') { if (playing) freeze(true); report(false); }
  }, POLL_MS);
  return () => { clearInterval(timer); for (const n of EVENTS) doc.removeEventListener(n, on, true); };
}
