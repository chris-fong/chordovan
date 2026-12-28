import { formatKey } from '../analysis/keyTracker.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import { barStrip } from './barStrip.ts';
import { layoutChart } from './chartLayout.ts';
import { loadFont } from './font.ts';
import { watchMedia } from './mediaWatch.ts';
import { type Clock, DELAY_S, type FromPage, type News, PORT, type Status, type ToPage } from './messages.ts';
import { Panel, type View } from './panel.ts';
import type { Place } from './panelDrag.ts';
import { Timeline } from './timeline.ts';

const SITES: [RegExp, string][] = [[/(^|\.)youtube\.com$/, 'YouTube'], [/(^|\.)spotify\.com$/, 'Spotify']];
const site = SITES.find(([r]) => r.test(location.hostname))?.[1] ?? location.hostname, BEATS_KEPT_S = 40;

async function run(): Promise<void> {
  const port = chrome.runtime.connect({ name: PORT }), timeline = new Timeline();
  let open = true, status: Status = 'listening', epoch = -1, clock: Clock | null = null, news: News | null = null, beats: BeatInBar[] = [], frame = 0;
  const send = (m: FromPage): void => { if (open) port.postMessage(m); };
  const waiting: ToPage[] = [];                                         // news that arrives before the panel is up
  let handle = (m: ToPage): void => { waiting.push(m); };
  port.onMessage.addListener((m: ToPage) => handle(m));
  const unwatch = watchMedia(document, navigator, send);

  const saved = (await chrome.storage.local.get(['view', 'place'])) as { view?: View; place?: Place };
  void loadFont(document);
  const finish = (): void => { cancelAnimationFrame(frame); unwatch(); panel.unmount(); };
  const panel = new Panel({
    close: () => { if (open) send({ type: 'close' }); else finish(); },
    transpose: (semitones) => { timeline.transpose = semitones; send({ type: 'transpose', semitones }); },
    view: (view) => void chrome.storage.local.set({ view }),
    moved: (place) => void chrome.storage.local.set({ place }),
  }, { view: saved.view, waitSec: DELAY_S });
  panel.mount(document, saved.place ?? null);
  panel.setStatus(status, site);

  const newStretch = (e: number): void => { if (e === epoch) return; epoch = e; timeline.reset(e); news = null; beats = []; };
  handle = (m) => {
    if (m.type === 'status') { status = m.status; panel.setStatus(status, site); return; }
    newStretch(m.epoch);
    if (m.type === 'clock') { clock = m; return; }
    news = m;
    timeline.key = m.key; timeline.add(m.epoch, m.events);
    const from = m.beats[0]?.t ?? Infinity;
    beats = [...beats.filter((b) => b.t < from - 0.05 && b.t > m.knownUntil - BEATS_KEPT_S), ...m.beats];      // bars are read again as more is heard
  };
  waiting.splice(0).forEach(handle);
  port.onDisconnect.addListener(() => { open = false; if (status !== 'blocked') finish(); });

  const draw = (): void => {
    frame = requestAnimationFrame(draw);
    if (!clock || clock.epoch !== epoch) return;
    const sec = clock.sec + (clock.running ? (Date.now() - clock.at) / 1000 : 0), chords = timeline.chords, m = news?.meter ?? null, key = timeline.key;
    panel.draw({
      moment: timeline.at(sec), strip: barStrip(beats, chords.map((c) => c.startSec), sec), measures: () => layoutChart(beats, chords, sec, news?.knownUntil ?? 0),
      key: key ? formatKey(key) : '', bpm: news?.bpm ?? null, meter: m ? `${m.beats}/${m.unit}` : '', dotted: m?.unit === 8 && m.beats % 3 === 0,
    });
  };
  frame = requestAnimationFrame(draw);
}
void run();
