import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchMedia } from '../../src/extension/mediaWatch.ts';
import type { FromPage } from '../../src/extension/messages.ts';

/** Just enough of a page: players whose events reach the document, and a media session. */
class Player { paused = true; ended = false; muted = false; volume = 1; currentTime = 0; duration = 200; loop = false; readyState = 4; isConnected = true; constructor(readonly page: Page) { page.players.push(this); }
  fire(type: string) { this.page.fire(type, this); }
  play() { this.paused = false; this.ended = false; this.fire('playing'); }
  pause() { this.paused = true; this.fire('pause'); }
  end() { this.currentTime = this.duration; this.paused = true; this.ended = true; this.fire('pause'); this.fire('ended'); }
  mute(on = true) { this.muted = on; this.fire('volumechange'); }
  seek(t: number) { this.currentTime = t; this.fire('seeking'); this.fire('playing'); }
}
class Page { players: Player[] = []; session = { playbackState: 'none' }; #on = new Map<string, Set<(e: unknown) => void>>();
  addEventListener(n: string, f: (e: unknown) => void) { (this.#on.get(n) ?? this.#on.set(n, new Set()).get(n)!).add(f); } removeEventListener(n: string, f: (e: unknown) => void) { this.#on.get(n)?.delete(f); }
  querySelectorAll() { return this.players; } fire(type: string, target: Player) { for (const f of this.#on.get(type) ?? []) f({ type, target }); } get listeners() { return [...this.#on.values()].reduce((a, s) => a + s.size, 0); } }

let page: Page, sent: string[], stop: () => void;
const start = () => { sent = []; stop = watchMedia(page as unknown as Document, { mediaSession: page.session } as unknown as Navigator, (m: FromPage) => sent.push(m.type === 'media' ? m.event : m.type === 'playing' ? `playing:${m.value}` : m.type)); };
const events = () => sent.filter((s) => !s.startsWith('playing')), state = () => sent.findLast((s) => s.startsWith('playing'));
const wait = (ms: number) => vi.advanceTimersByTime(ms);
beforeEach(() => { vi.useFakeTimers(); page = new Page(); }); afterEach(() => { stop(); vi.useRealTimers(); });

test('a player already going is noticed, then pause and play', () => { const p = new Player(page); p.play(); start(); expect(state()).toBe('playing:true'); p.pause(); p.play(); expect(events()).toEqual(['pause', 'play']); });
test('a video that ends is not a pause, so its last seconds still play, and not a fault', () => { const p = new Player(page); start(); p.play(); p.end(); expect(events()).toEqual([]); expect(state()).toBe('playing:false'); });
test('muting is not a pause and not a fault', () => { const p = new Player(page); start(); p.play(); p.mute(); expect(events()).toEqual([]); expect(state()).toBe('playing:false'); p.mute(false); expect(events()).toEqual([]); expect(state()).toBe('playing:true'); });
test('volume at zero counts as muted', () => { const p = new Player(page); start(); p.play(); p.volume = 0; p.fire('volumechange'); expect(state()).toBe('playing:false'); });
test('waiting for the network is not a fault', () => { const p = new Player(page); start(); p.play(); p.readyState = 2; p.fire('waiting'); expect(state()).toBe('playing:false'); expect(events()).toEqual([]); p.readyState = 4; p.fire('playing'); expect(state()).toBe('playing:true'); });
test('in a feed: one pauses, the next starts muted and is then unmuted', () => { const a = new Player(page), b = new Player(page); start(); a.play(); b.muted = true; b.play(); a.pause(); expect(events()).toEqual(['pause']); b.mute(false); expect(events()).toEqual(['pause', 'play']); });
test('a second clip pausing does not stop the song', () => { const song = new Player(page), clip = new Player(page); start(); song.play(); clip.play(); clip.pause(); expect(events()).toEqual([]); expect(state()).toBe('playing:true'); });
test('after a short sound ends, pausing the song still works', () => { const song = new Player(page), ping = new Player(page); start(); song.play(); ping.play(); ping.end(); expect(events()).toEqual([]); song.pause(); expect(events()).toEqual(['pause']); });
test('muted previews are ignored', () => { const song = new Player(page), preview = new Player(page); start(); song.play(); preview.muted = true; preview.play(); preview.seek(5); preview.pause(); expect(events()).toEqual([]); });
test('a skip is reported, while playing or paused', () => { const p = new Player(page); start(); p.play(); wait(300); p.seek(90); expect(events()).toEqual(['seek']); p.pause(); wait(300); p.currentTime = 20; p.fire('seeking'); expect(events()).toEqual(['seek', 'pause', 'seek']); });
test('a loop going round is not a skip', () => { const p = new Player(page); start(); p.loop = true; p.play(); p.currentTime = 199.8; wait(150); p.seek(0); expect(events()).toEqual(['loop']); });
test('a player closing a small gap is not a skip', () => { const p = new Player(page); start(); p.play(); p.currentTime = 50; wait(150); p.seek(50.3); expect(events()).toEqual([]); });
test('starting again from the middle is a skip', () => { const p = new Player(page); start(); p.play(); p.currentTime = 100; wait(150); p.seek(0); expect(events()).toEqual(['seek']); });
test('a hidden player is followed through the media session', () => { page.session.playbackState = 'playing'; start(); wait(200); expect(state()).toBe('playing:true'); page.session.playbackState = 'paused'; wait(200); page.session.playbackState = 'playing'; wait(200); expect(events()).toEqual(['pause', 'play']); });
test('stopping leaves nothing behind', () => { new Player(page).play(); start(); expect(page.listeners).toBeGreaterThan(0); stop(); expect(page.listeners).toBe(0); expect(vi.getTimerCount()).toBe(0); });
