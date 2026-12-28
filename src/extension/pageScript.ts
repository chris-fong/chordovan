import { formatKey } from '../analysis/keyTracker.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import { barStrip } from './barStrip.ts';
import { layoutChart } from './chartLayout.ts';
import { loadFont } from './font.ts';
import { watchMedia } from './mediaWatch.ts';
import { type Clock, DELAY_S, type FromPage, type News, PORT, type Status, type ToPage, type WholeSong } from './messages.ts';
import { Panel, type View } from './panel.ts';
import type { Place } from './panelDrag.ts';
import { SongFollower } from './songFollower.ts';
import { Timeline } from './timeline.ts';

const SITES: [RegExp, string][] = [[/(^|\.)youtube\.com$/, 'YouTube'], [/(^|\.)spotify\.com$/, 'Spotify']];
const BEHIND_S = 40, AHEAD_S = 40;
const site = SITES.find(([r]) => r.test(location.hostname))?.[1] ?? location.hostname, REPLACED = 'chord-panel-replaced';

async function run(): Promise<void> {
  const port = chrome.runtime.connect({ name: PORT }), timeline = new Timeline();
  let open = true, status: Status = 'idle', epoch = -1, clock: Clock | null = null, news: News | null = null, beats: BeatInBar[] = [];
  const send = (m: FromPage): void => { if (open) port.postMessage(m); };
  const waiting: ToPage[] = [];                                         // news that arrives before the panel is up
  let handle = (m: ToPage): void => { waiting.push(m); };
  port.onMessage.addListener((m: ToPage) => handle(m));
  let unwatch = (): void => {}, naming = 0, title = '', whole: WholeSong | null = null, late = 0;
  const name = (): void => {
    const track = navigator.mediaSession?.metadata, text = track?.title ? [track.title, track.artist].filter(Boolean).join(' - ') : document.title.replace(/^\(\d+\)\s*/, '');
    if (text !== title) { title = text; send({ type: 'title', text, sure: !!track?.title }); }
  };
  /** Where nothing can be read beforehand: follow the player from outside, a few seconds behind. */
  const goLive = (): void => { whole = null; timeline.reset(epoch); unwatch = watchMedia(document, navigator, send); send({ type: 'live' }); name(); naming = window.setInterval(name, 1000); };
  // One panel per page: a new one takes the place of whatever an earlier start left behind
  let frame = 0, panel: Panel | null = null, follower: SongFollower | null = null, gone = false;
  const rest = (): void => { cancelAnimationFrame(frame); clearInterval(naming); unwatch(); follower?.stop(); };
  const finish = (): void => { gone = true; rest(); document.removeEventListener(REPLACED, finish); panel?.unmount(); };
  document.dispatchEvent(new Event(REPLACED));
  document.addEventListener(REPLACED, finish);
  port.onDisconnect.addListener(() => { open = false; if (status === 'blocked') rest(); else finish(); });       // that message stays until it is closed

  const saved = (await chrome.storage.local.get(['view', 'place'])) as { view?: View; place?: Place };
  void loadFont(document);
  if (gone) return;                                                     // turned off while the settings were loading
  const shown = panel = new Panel({
    close: () => { if (open) send({ type: 'close' }); else finish(); },
    transpose: (semitones) => { timeline.transpose = semitones; send({ type: 'transpose', semitones }); },
    view: (view) => void chrome.storage.local.set({ view }),
    moved: (place) => void chrome.storage.local.set({ place }),
  }, { view: saved.view, waitSec: DELAY_S, version: chrome.runtime.getManifest().version });
  shown.mount(document, saved.place ?? null);
  shown.setStatus(status, site);
  const say = (s: Status): void => { if (s !== status) { status = s; shown.setStatus(s, site); } };
  const following = follower = new SongFollower({
    send, status: say, share: (n) => shown.progress(n), live: goLive,
    song: (s) => { whole = s; timeline.reset(++epoch); if (s) timeline.replace(epoch, s.chords.map((c, i) => ({ id: i + 1, ...c, revised: false }))); },
  });

  const newStretch = (e: number): void => { if (e === epoch) return; epoch = e; timeline.reset(e); news = null; beats = []; };
  handle = (m) => {
    if (m.type === 'status') { say(m.status); return; }
    if (m.type === 'late') { late = m.sec; return; }
    if (m.type !== 'clock' && m.type !== 'news') { following.hear(m); return; }
    newStretch(m.epoch);
    if (m.type === 'clock') { clock = m; return; }
    news = m;
    timeline.hearKey(m.key); if (m.events) timeline.replace(m.epoch, m.events);
    beats = m.beats;
  };
  waiting.splice(0).forEach(handle);
  if (open) following.start();

  /** Everything is known: only the player's place in the song changes. */
  const drawWhole = (song: WholeSong): void => {
    const sec = (following.media?.currentTime ?? 0) - late, said = song.readings.findLast((r) => r.t <= Math.max(sec, song.from)), m = said?.meter ?? null, near = song.beats.filter((b) => b.t > sec - BEHIND_S && b.t < sec + AHEAD_S);
    timeline.hearKey(said?.key ?? null);
    const chords = timeline.chords, key = timeline.key;
    shown.draw({
      moment: timeline.at(sec), strip: barStrip(near, chords.map((c) => c.startSec), sec), measures: () => layoutChart(near, chords, sec, song.to),
      key: key ? formatKey(key) : '', bpm: said?.bpm ?? null, meter: m ? `${m.beats}/${m.unit}` : '', dotted: m?.unit === 8 && m.beats % 3 === 0, certain: true,
    });
  };
  const draw = (): void => {
    frame = requestAnimationFrame(draw);
    if (whole) { drawWhole(whole); return; }
    if (!clock || clock.epoch !== epoch) return;
    const sec = clock.sec + (clock.running ? (Date.now() - clock.at) / 1000 : 0), chords = timeline.chords, m = news?.meter ?? null, key = timeline.key;
    shown.draw({
      moment: timeline.at(sec), strip: barStrip(beats, chords.map((c) => c.startSec), sec), measures: () => layoutChart(beats, chords, sec, news?.knownUntil ?? 0),
      key: key ? formatKey(key) : '', bpm: news?.bpm ?? null, meter: m ? `${m.beats}/${m.unit}` : '', dotted: m?.unit === 8 && m.beats % 3 === 0,
    });
  };
  if (open) frame = requestAnimationFrame(draw);
}
void run();
