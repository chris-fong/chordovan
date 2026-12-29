import type { FromTap, ToTap } from '../extension/tapMessages.ts';
import type { Player } from './player.ts';

const PLAYER = 'https://www.youtube.com', ASK_MS = 250, NO_EXTENSION_MS = 4000, LONGEST_WAIT_MS = 90_000;
/** Why a video could not be read: `extension` is not there, YouTube does not let it `embed`, or something else. */
export class Unreadable extends Error { constructor(readonly why: 'extension' | 'embed' | 'other') { super(why); } }

interface YtPlayer { getCurrentTime(): number; getDuration(): number; getPlayerState(): number; getIframe(): HTMLIFrameElement; playVideo(): void; pauseVideo(): void; mute(): void; unMute(): void; seekTo(sec: number, ahead: boolean): void; setPlaybackRate(r: number): void; getPlaybackRate(): number; destroy(): void }
interface YtEvents { onReady(): void; onError(e: { data: number }): void }
declare global { interface Window { YT?: { Player: new (at: HTMLElement, o: object) => YtPlayer }; onYouTubeIframeAPIReady?: () => void } }

let api: Promise<void> | null = null;
/** YouTube's own script, loaded only when a YouTube link is opened. */
const loadApi = (): Promise<void> => (api ??= new Promise((done, fail) => {
  window.onYouTubeIframeAPIReady = () => done();
  const s = document.createElement('script'); s.src = `${PLAYER}/iframe_api`; s.onerror = () => { api = null; s.remove(); fail(new Unreadable('other')); }; document.head.append(s);
}));

/** A video in YouTube's player. With the extension in the browser, its sound can be read before it plays. */
export class YouTubePlayer implements Player {
  readonly sounds = true;
  readonly shifts = false;
  semitones = 0;
  readonly #yt: YtPlayer;
  readonly #key: string;
  #closed = false;
  #broken: Unreadable | null = null;
  #failed: ((e: Unreadable) => void) | null = null;
  title = '';

  /** Puts the player in `box`. Rejects when YouTube will not have the video there. */
  static async open(id: string, box: HTMLElement): Promise<YouTubePlayer> {
    await loadApi();
    const at = document.createElement('div'); box.replaceChildren(at);
    return new Promise((done, fail) => {
      // some videos only say that they may not be shown elsewhere once they are to play
      let player: YouTubePlayer | null = null;
      const events: YtEvents = { onReady: () => done(player = new YouTubePlayer(yt, id)), onError: ({ data }) => { const e = new Unreadable([101, 150, 153].includes(data) ? 'embed' : 'other'); fail(e); if (player) { player.#broken = e; player.#failed?.(e); } } };
      const yt = new window.YT!.Player(at, { videoId: id, width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events });
    });
  }
  private constructor(yt: YtPlayer, id: string) { this.#yt = yt; this.#key = `youtube:${id}`; }

  get duration(): number { return this.#yt.getDuration() || 0; }
  get time(): number { return this.#yt.getCurrentTime() || 0; }
  /** 1 is playing, 3 is loading more. */
  get paused(): boolean { return ![1, 3].includes(this.#yt.getPlayerState()); }
  get rate(): number { return this.#yt.getPlaybackRate() || 1; }
  set rate(r: number) { this.#yt.setPlaybackRate(r); }
  async play(): Promise<void> { this.#yt.playVideo(); }
  pause(): void { this.#yt.pauseVideo(); }
  seek(sec: number, more = false): void { this.#yt.seekTo(Math.max(0, sec), !more); }
  close(): void { this.#closed = true; this.#yt.destroy(); }

  /** The whole song's sound, from the extension inside YouTube's player. `share` is how much has been loaded, 0 to 1; `advert` hears whether one is playing. */
  sound(share: (n: number) => void, advert: (on: boolean) => void): Promise<Uint8Array[]> {
    if (this.#broken) return Promise.reject(this.#broken);
    const frame = this.#yt.getIframe().contentWindow!, tell = (m: ToTap): void => frame.postMessage(m, PLAYER);
    return new Promise<Uint8Array[]>((done, fail) => {
      let answered = false, asked = false;
      const end = (act: () => void): void => { removeEventListener('message', hear); clearInterval(asking); clearTimeout(absent); clearTimeout(late); if (!this.#closed) { this.#yt.pauseVideo(); this.#yt.seekTo(0, true); this.#yt.unMute(); } act(); };
      const hear = (e: MessageEvent<FromTap>): void => {
        if (e.source !== frame || e.origin !== PLAYER || e.data?.from !== 'chord-tap') return;
        const m = e.data; answered = true;
        // adverts run as always, and their time does not count
        if (m.type === 'song') { if (!asked) advert(m.advert); if (m.advert) { clearTimeout(late); late = setTimeout(tooLate, LONGEST_WAIT_MS); } if (m.key === this.#key) this.title = m.title || this.title; if (m.key === this.#key && !m.advert && m.length > 0 && !asked) { asked = true; this.#yt.pauseVideo(); tell({ to: 'chord-tap', type: 'read', key: m.key }); } return; }
        if (m.key !== this.#key) return;
        if (m.type === 'share') share(m.share); else if (m.type === 'sound') end(() => done(m.runs)); else end(() => fail(new Unreadable('other')));
      };
      const asking = setInterval(() => { if (this.#closed) end(() => fail(new Unreadable('other'))); else tell({ to: 'chord-tap', type: 'look' }); }, ASK_MS);
      const absent = setTimeout(() => { if (!answered) end(() => fail(new Unreadable('extension'))); }, NO_EXTENSION_MS), tooLate = (): void => end(() => fail(new Unreadable('other'))); let late = setTimeout(tooLate, LONGEST_WAIT_MS);
      addEventListener('message', hear); this.#failed = (e) => end(() => fail(e));
      // the video is only loaded once it plays
      this.#yt.mute(); this.#yt.playVideo();
    });
  }
}
