import type { FromPage } from './messages.ts';

const POLL_MS = 100;

/**
 * Reports play, pause and skip for the player the user hears. Muted players, such as hover previews, are ignored.
 * Sites that hide their player (Spotify) are followed through the page's media-session state instead.
 * Returns a function that stops watching.
 */
export function watchMedia(doc: Document, nav: Navigator, send: (m: FromPage) => void): () => void {
  let current: HTMLMediaElement | null = null, playing: boolean | null = null;
  const audible = (m: HTMLMediaElement): boolean => !m.muted && m.volume > 0;
  const report = (now: boolean | null): void => {
    if (now === playing) return;
    const before = playing;
    playing = now;
    send({ type: 'playing', value: now });
    if (now === false) send({ type: 'media', event: 'pause' });
    else if (now === true && before === false) send({ type: 'media', event: 'play' });
  };
  const on = (e: Event): void => {
    const m = e.target;
    if (!(m instanceof HTMLMediaElement)) return;
    if (e.type === 'playing' && audible(m)) current = m;
    if (m !== current) return;
    if (e.type === 'playing') report(true);
    else if (e.type === 'pause' && !m.ended) report(false);
    else if (e.type === 'seeking') send({ type: 'media', event: 'seek' });
  };
  const names = ['playing', 'pause', 'seeking'] as const;
  for (const n of names) doc.addEventListener(n, on, true);

  current = [...doc.querySelectorAll('video, audio')].find((m): m is HTMLMediaElement => m instanceof HTMLMediaElement && !m.paused && audible(m)) ?? null;
  if (current) report(true);

  const timer = setInterval(() => {
    if (current?.isConnected) return;
    const state = nav.mediaSession?.playbackState;
    if (state === 'playing' || state === 'paused') report(state === 'playing');
  }, POLL_MS);
  return () => { clearInterval(timer); for (const n of names) doc.removeEventListener(n, on, true); };
}
