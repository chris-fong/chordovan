import { firstGap, join, type Range } from './ranges.ts';
import type { FromTap, ToTap } from './tapMessages.ts';

// Runs inside YouTube's own page from its very start. The player loads a song's sound in pieces, well ahead of what is heard;
// this keeps a copy of those pieces in memory, and when the panel asks, lets the player load the rest of the song at once.
// Nothing is kept for adverts, and the copy goes when another video starts.
// The same is done for Chordovan's own site when it shows YouTube's player. In any other page's player this does nothing.
declare const __SITES__: string[];
const HOP_WAIT_MS = 120, STUCK_MS = 5000, GIVE_UP_AFTER = 2, LOOK_MS = 250, MOST_BYTES = 80e6;

interface Player extends HTMLElement { getVideoData?(): { video_id?: string; title?: string; author?: string; isLive?: boolean } }
interface Tap { runs: Uint8Array[][]; bytes: number; buffers: SourceBuffer[]; covered: Range[] }


/** `outside` is the site around the player, or null on YouTube itself. */
function tap(outside: string | null): void {
  const taps = new Map<string, Tap>(), ofSource = new WeakMap<MediaSource, Tap>(), ofBuffer = new WeakMap<SourceBuffer, Tap>();
  const say = (m: FromTap): void => (outside ? parent : window).postMessage(m, outside ?? location.origin, m.type === 'sound' ? m.runs.map((r) => r.buffer as ArrayBuffer) : []);
  const ranges = (b: SourceBuffer): Range[] => { try { return Array.from({ length: b.buffered.length }, (_, i): Range => [b.buffered.start(i), b.buffered.end(i)]); } catch { return []; } };

  const { createObjectURL } = URL, { addSourceBuffer } = MediaSource.prototype, { appendBuffer, abort } = SourceBuffer.prototype;
  URL.createObjectURL = function (o: Blob | MediaSource): string {
    const url = createObjectURL.call(URL, o);
    if (o instanceof MediaSource) { const tap: Tap = { runs: [], bytes: 0, buffers: [], covered: [] }; ofSource.set(o, tap); taps.set(url, tap); for (const old of [...taps.keys()].slice(0, -8)) taps.delete(old); }
    return url;
  };
  MediaSource.prototype.addSourceBuffer = function (type: string): SourceBuffer {
    const buffer = addSourceBuffer.call(this, type), tap = ofSource.get(this);
    if (tap && /^audio\//.test(type)) {
      tap.buffers.push(buffer); tap.runs.push([]); ofBuffer.set(buffer, tap);
      buffer.addEventListener('updateend', () => { tap.covered = join(tap.covered, ranges(buffer)); });
    }
    return buffer;
  };
  SourceBuffer.prototype.appendBuffer = function (data: BufferSource): void {
    const tap = ofBuffer.get(this);
    if (tap && tap.bytes < MOST_BYTES) { const b = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice() : new Uint8Array(data).slice(); tap.runs.at(-1)!.push(b); tap.bytes += b.length; }
    appendBuffer.call(this, data);
  };
  SourceBuffer.prototype.abort = function (): void { const tap = ofBuffer.get(this); if (tap?.runs.at(-1)!.length) tap.runs.push([]); abort.call(this); };

  const player = (): Player | null => document.querySelector<Player>('#movie_player'), video = (): HTMLVideoElement | null => player()?.querySelector('video') ?? null;
  const advert = (): boolean => !!player()?.classList.contains('ad-showing');
  // which taps belong to which song: a player may go through several for one video, before and after an advert
  let songKey: string | null = null, songTaps = new Set<Tap>(), reading: string | null = null, last = '';

  function look(force = false): void {
    const v = video(), data = player()?.getVideoData?.(), ad = advert(), ready = !!v && !ad && Number.isFinite(v.duration) && v.readyState >= 1, key = data?.video_id && !data.isLive ? `youtube:${data.video_id}` : null;
    if (key !== songKey) { songKey = key; songTaps = new Set(); }
    if (ready) { const tap = taps.get(v.currentSrc); if (tap && tap.buffers.length) songTaps.add(tap); }
    const m = { from: 'chord-tap', type: 'song', key: ready || ad ? key : null, title: [data?.title, data?.author].filter(Boolean).join(' - '), length: ready ? v.duration : 0, advert: ad } as const, text = JSON.stringify(m);
    if (force || text !== last) { last = text; say(m); }
  }

  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const covered = (): Range[] => [...songTaps].reduce<Range[]>((a, t) => join(a, t.covered), []);

  /** Skips to each missing part in turn until the player has loaded the whole song, then goes back to where it was. */
  async function read(key: string): Promise<void> {
    if (reading) return;
    reading = key;
    const v = video()!, length = v.duration, was = v.currentTime, playing = !v.paused;
    try {
      if (!songTaps.size) throw new Error('refresh');
      let vain = 0, moved = false;
      for (;;) {
        if (songKey !== key) return;                                      // another video took over
        if (advert()) { await sleep(LOOK_MS); continue; }                 // adverts run as always
        const known = covered(), gap = firstGap(known, length);
        say({ from: 'chord-tap', type: 'share', key, share: Math.min(1, known.reduce((a, [f, t]) => a + t - f, 0) / length) });
        if (gap === null) break;
        if (vain >= GIVE_UP_AFTER) throw new Error('slow');
        if (moved || Math.abs(v.currentTime - gap) > 1) v.currentTime = Math.max(0, gap - 0.05);
        moved = true;
        // wait for it to start coming, then until it stops
        const size = (): number => [...songTaps].reduce((a, t) => a + t.bytes, 0);
        let bytes = size(), at = performance.now(), any = false;
        while (performance.now() - at < (any ? HOP_WAIT_MS : STUCK_MS) && !advert() && songKey === key) { await sleep(20); look(); const now = size(); if (now !== bytes) { bytes = now; at = performance.now(); any = true; } }
        vain = any || advert() ? 0 : vain + 1;
      }
      const runs = [...songTaps].flatMap((t) => t.runs).filter((r) => r.length).map((r) => { const out = new Uint8Array(r.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of r) { out.set(b, o); o += b.length; } return out; });
      say({ from: 'chord-tap', type: 'sound', key, length, runs });
    } catch (e) { say({ from: 'chord-tap', type: 'failed', key, why: e instanceof Error ? e.message : String(e) }); } finally {
      reading = null;
      if (songKey === key && !advert()) { v.currentTime = was; if (playing && v.paused) void v.play().catch(() => {}); }
    }
  }

  addEventListener('message', (e: MessageEvent<ToTap>) => {
    if (e.source !== (outside ? parent : window) || (outside && e.origin !== outside) || e.data?.to !== 'chord-tap') return;
    if (e.data.type === 'look') look(true); else if (e.data.key === songKey) void read(e.data.key);
  });
  setInterval(look, LOOK_MS);
}

const around = window === top ? null : location.ancestorOrigins?.[0] ?? '';
if (around === null || __SITES__.includes(around)) tap(around);
