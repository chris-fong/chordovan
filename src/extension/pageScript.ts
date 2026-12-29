import { formatKey } from '../analysis/keyTracker.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import { barStrip, swingAt } from './barStrip.ts';
import { layoutChart, type Measure } from './chartLayout.ts';
import { loadFont } from './font.ts';
import { countIn } from './countIn.ts';
import { readSettings, type Settings } from './settings.ts';
import { ClickPlanner } from './clickPlanner.ts';
import { watchMedia } from './mediaWatch.ts';
import { type Clock, DELAY_S, type FromPage, type News, PORT, type Status, type ToPage, type WholeSong } from './messages.ts';
import { Panel, type View } from './panel.ts';
import type { Place } from './panelDrag.ts';
import { SongFollower } from './songFollower.ts';
import { type ChordView, Timeline } from './timeline.ts';

const SITES: [RegExp, string][] = [[/(^|\.)youtube\.com$/, 'YouTube'], [/(^|\.)spotify\.com$/, 'Spotify']];
const BEHIND_S = 40, AHEAD_S = 40;
/** How often clicks are planned, and how far ahead: further while the tab is hidden, where timers may run once a second. */
const PLAN_MS = 25, PLAN_S = 0.6, PLAN_HIDDEN_S = 2.5;
/** A moment to get ready before the first click, and how long the player takes from being told to play until it sounds. */
const READY_MS = 200, STARTS_MS = 60, COUNTED_MS = 1500;
/** A player rounds its place in the song, so one sent to a chord's start may say it is just before it. */
const ROUNDED_S = 0.001;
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
  const goLive = (): void => { whole = null; if (panel) panel.whole = false; timeline.reset(epoch); unwatch = watchMedia(document, navigator, send); send({ type: 'live' }); name(); naming = window.setInterval(name, 1000); };
  // One panel per page: a new one takes the place of whatever an earlier start left behind
  let frame = 0, panel: Panel | null = null, follower: SongFollower | null = null, gone = false;
  const rest = (): void => { cancelAnimationFrame(frame); clearInterval(naming); clearInterval(clicking); clearTimeout(counting); document.removeEventListener('play', onPlay, true); unwatch(); follower?.stop(); };
  const finish = (): void => { gone = true; rest(); document.removeEventListener(REPLACED, finish); panel?.unmount(); };
  document.dispatchEvent(new Event(REPLACED));
  document.addEventListener(REPLACED, finish);
  port.onDisconnect.addListener(() => { open = false; if (status === 'blocked') rest(); else finish(); });       // that message stays until it is closed

  const planner = new ClickPlanner();
  let clicking = 0;
  /** The place in the song being heard, how fast it runs, and the beats around it. Null while nothing plays. */
  const place = (): { sec: number; rate: number; beats: BeatInBar[] } | null => {
    if (whole) { const m = follower?.media; return m && !m.paused && !m.seeking && m.readyState >= 3 && !document.querySelector('.ad-showing') ? { sec: m.currentTime - late, rate: m.playbackRate, beats: whole.beats.filter((b) => b.t > counted) } : null; }
    if (status !== 'playing' && status !== 'slow') return null;
    return clock?.running && clock.epoch === epoch ? { sec: clock.sec + (Date.now() - clock.at) / 1000, rate: 1, beats } : null;
  };
  const click = (): void => {
    const p = place(), { drop, clicks } = p ? planner.plan(p.sec, Date.now(), p.rate, p.beats, document.hidden ? PLAN_HIDDEN_S : PLAN_S) : planner.stop();
    if (drop || clicks.length) send({ type: 'clicks', on: true, drop, clicks, volume: settings.volume });
  };
  const tick = (on: boolean): void => {
    clearInterval(clicking); planner.stop(); stopCount(); send({ type: 'clicks', on, drop: true, clicks: [], volume: settings.volume });
    if (on) clicking = window.setInterval(click, PLAN_MS);
  };
  // Count-in: when the player is started, it waits while beats are counted, and comes in on the beat
  let counting = 0, counted = -Infinity;                 // beats up to here were clicked by the count
  const stopCount = (): void => { if (!counting) return; clearTimeout(counting); counting = 0; send({ type: 'clicks', on: settings.metronome, drop: true, clicks: [], volume: settings.volume }); };
  const onPlay = (e: Event): void => {
    const m = follower?.media;
    if (!m || e.target !== m || !whole || !settings.metronome || !settings.countIn || document.querySelector('.ad-showing')) return;
    if (counting < 0) { counting = 0; return; }                          // our own start
    if (counting) { stopCount(); return; }                               // pressed again: no more waiting
    const c = countIn(whole.beats, m.currentTime, settings.countIn);
    if (!c) return;
    m.pause(); m.currentTime = c.from; planner.stop();
    const start = Date.now() + READY_MS + (c.lengthS * 1000) / m.playbackRate;
    send({ type: 'clicks', on: true, drop: true, volume: settings.volume, clicks: c.clicks.map(({ before, first }) => ({ wall: start - (before * 1000) / m.playbackRate, first })) });
    counting = window.setTimeout(() => { counting = -1; counted = c.from + 0.1; setTimeout(() => { counted = -Infinity; }, COUNTED_MS); void m.play().catch(() => { counting = 0; }); }, start - Date.now() - STARTS_MS);
  };
  document.addEventListener('play', onPlay, true);

  const saved = (await chrome.storage.local.get(['view', 'place', 'settings'])) as { view?: View; place?: Place; settings?: unknown };
  let settings: Settings = readSettings(saved.settings), heardAt = settings.volume;
  timeline.detailed = settings.detailed; timeline.numbers = settings.numbers;
  void loadFont(document);
  if (gone) return;                                                     // turned off while the settings were loading
  let bars: { chords: ChordView[]; measures: Measure<ChordView>[] } | null = null;        // laid out once, not every frame
  const shown = panel = new Panel({
    close: () => { if (open) send({ type: 'close' }); else finish(); },
    settings: (s, still) => {
      const before = settings; settings = s; timeline.detailed = s.detailed; timeline.numbers = s.numbers;
      if (still) void chrome.storage.local.set({ settings: s });
      if (s.metronome !== before.metronome) tick(s.metronome);
      else if (s.volume !== before.volume || (still && s.volume !== heardAt)) send({ type: 'clicks', on: true, drop: false, volume: s.volume, clicks: still && s.volume !== heardAt && !(s.metronome && place()) ? [{ wall: Date.now() + 30, first: true }] : [] });      // let it be heard once
      if (still) heardAt = s.volume;
    },
    seek: (sec) => {
      const m = follower?.media; if (!m || !whole) return;
      const waits = counting > 0; stopCount(); m.currentTime = sec + late;
      if (waits) void m.play().catch(() => {});                          // counts again, to the new place
    },
    transpose: (semitones) => { timeline.transpose = semitones; send({ type: 'transpose', semitones }); },
    view: (view) => void chrome.storage.local.set({ view }),
    moved: (place) => void chrome.storage.local.set({ place }),
  }, { view: saved.view, waitSec: DELAY_S, version: chrome.runtime.getManifest().version, settings });
  shown.mount(document, saved.place ?? null);
  shown.setStatus(status, site);
  const say = (told: Status): void => { const s = told === 'paused' && counting > 0 ? 'counting' : told; if (s !== status) { status = s; shown.setStatus(s, site); } };
  const following = follower = new SongFollower({
    send, status: say, share: (n) => shown.progress(n), live: goLive,
    song: (s) => { whole = s; bars = null; shown.whole = s !== null; timeline.reset(++epoch); if (s) { timeline.keys = s.readings.map(({ t, key }) => ({ t, key })); timeline.replace(epoch, s.chords.map((c, i) => ({ id: i + 1, ...c, revised: false }))); } },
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
  if (open && settings.metronome) tick(true);

  /** Everything is known: only the player's place in the song changes. */
  const drawWhole = (song: WholeSong): void => {
    const all = (chords: ChordView[]): Measure<ChordView>[] => { if (bars?.chords !== chords) bars = { chords, measures: layoutChart(song.beats, chords, -1, song.to, true) }; return bars.measures; };
    const sec = (following.media?.currentTime ?? 0) - late + ROUNDED_S, said = song.readings.findLast((r) => r.t <= Math.max(sec, song.from)), m = said?.meter ?? null, near = song.beats.filter((b) => b.t > sec - BEHIND_S && b.t < sec + AHEAD_S);
    timeline.hearKey(said?.key ?? null);
    const chords = timeline.chords, key = timeline.key;
    shown.draw({
      sec, chords, swing: swingAt(near, sec), moment: timeline.at(sec), strip: barStrip(near, chords.map((c) => c.startSec), sec), measures: () => (near.length ? all(chords) : []),
      key: key ? formatKey(key) : '', bpm: said?.bpm ?? null, meter: m ? `${m.beats}/${m.unit}` : '', dotted: m?.unit === 8 && m.beats % 3 === 0, certain: true,
    });
  };
  const draw = (): void => {
    frame = requestAnimationFrame(draw);
    if (whole) { drawWhole(whole); return; }
    if (!clock || clock.epoch !== epoch) return;
    const sec = clock.sec + (clock.running ? (Date.now() - clock.at) / 1000 : 0), chords = timeline.chords, m = news?.meter ?? null, key = timeline.key;
    shown.draw({
      sec, chords, swing: swingAt(beats, sec), moment: timeline.at(sec), strip: barStrip(beats, chords.map((c) => c.startSec), sec), measures: () => layoutChart(beats, chords, sec, news?.knownUntil ?? 0),
      key: key ? formatKey(key) : '', bpm: news?.bpm ?? null, meter: m ? `${m.beats}/${m.unit}` : '', dotted: m?.unit === 8 && m.beats % 3 === 0,
    });
  };
  if (open) frame = requestAnimationFrame(draw);
}
void run();
