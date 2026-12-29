import { CQT_SR } from '../analysis/cqt.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import { decode } from '../audio/decode.ts';
import { barStrip, swingAt } from '../extension/barStrip.ts';
import { layoutChart, type Measure } from '../extension/chartLayout.ts';
import { el } from '../extension/draw.ts';
import { type Fault, LONGEST_SONG_S, type News, type WholeSong } from '../extension/messages.ts';
import { NowView, type Sizes } from '../extension/nowView.ts';
import { MOST_BEATS, readSettings, type Settings } from '../extension/settings.ts';
import { SettingsCard } from '../extension/settingsCard.ts';
import { type ChordView, Timeline } from '../extension/timeline.ts';
import { assemble } from '../songs/container.ts';
import { songStore } from '../songs/store.ts';
import { aiffToWav } from './aiff.ts';
import { facts, markChanges } from './changes.ts';
import { chartText } from './chartText.ts';
import { type Link, readLink } from './links.ts';
import { Metronome } from './metronome.ts';
import { FilePlayer, type Player, SilentPlayer } from './player.ts';
import { CHROME_DOWNLOAD, CHROME_STORE, FIREFOX_STORE } from './project.ts';
import { Reader } from './reader.ts';
import { Sheet } from './sheet.ts';
import { soundStore } from './soundStore.ts';
import { spectrum } from './spectrum.ts';
import { canShareTabs, NoSound, TabSound } from './tabSound.ts';
import { clock, type Loop, TimelineView } from './timelineView.ts';
import { Unreadable, YouTubePlayer } from './youtube.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const BEHIND_S = 40, AHEAD_S = 40, ROUNDED_S = 0.001, LOOP_BARS = 4, SLOWEST = 0.5, FASTEST = 1.5, SPEED_STEP = 0.05, COPIED_MS = 1600, MOST_BYTES = 400e6;
const WIDE: Sizes = { anchor: 116, large: 104, widest: 440 }, NARROW: Sizes = { anchor: 56, large: 64, widest: 220 };
const wide = matchMedia('(min-width: 760px)'), still = matchMedia('(prefers-reduced-motion: reduce)');

// --- what is open ---------------------------------------------------------------------------------------------------
const reader = new Reader(), timeline = new Timeline();
let settings: Settings = readSettings(load('settings')), semitones = 0;
let player: Player | null = null, song: WholeSong | null = null, title = '', about = '', visit = 0, epoch = 0, loop: Loop | null = null, reading = false;
let live: { tab: TabSound; news: News | null; name: string } | null = null;
let chart: { chords: ChordView[]; bars: number; measures: Measure<ChordView>[] } | null = null;
timeline.detailed = settings.detailed; timeline.numbers = settings.numbers;

function load(name: string): unknown { try { return JSON.parse(localStorage.getItem(`chordovan.${name}`) ?? 'null'); } catch { return null; } }
function save(name: string, value: unknown): void { try { localStorage.setItem(`chordovan.${name}`, JSON.stringify(value)); } catch { /* private window */ } }

// --- the song's screen ----------------------------------------------------------------------------------------------
const now = new NowView(wide.matches ? WIDE : NARROW), sheet = new Sheet((sec) => jump(sec), $('stage'));
const line = new TimelineView({ seek: (sec, more) => jump(sec, more), loop: (l) => { loop = line.loop = l; } });
wide.addEventListener('change', () => { now.sizes = wide.matches ? WIDE : NARROW; now.clear(); });
$('ribbon').append(now.row, now.bar);
now.row.addEventListener('click', (e) => { const sec = (e.target as Element).closest<HTMLElement>('[data-sec]')?.dataset.sec; if (sec !== undefined && song) { now.follow(); jump(+sec); } });
const heard = el('span', 'heard', '0:00'), total = el('span', 'total', '0:00'), times = el('div', 'times'); times.append(heard, total);
$('where').append(line.root, times); $('sheet').append(sheet.root);

const button = (name: string, label: string, inner: string, act: () => void): HTMLButtonElement => { const b = el('button', name); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.innerHTML = inner; b.addEventListener('click', act); return b; };
const PLAY = '<svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true"><path class="go" d="M6 3.6v14.8c0 .8.9 1.3 1.6.9l11.6-7.4c.6-.4.6-1.4 0-1.8L7.6 2.7C6.9 2.3 6 2.8 6 3.6z"/><path class="rest" d="M5 3h4v16H5zM13 3h4v16h-4z"/></svg>';
const playButton = button('play', 'Play', PLAY, () => toggle());
/** A value with a button on either side; the value itself goes back to the usual. */
function stepper(label: string, less: string, more: string, back: string, step: (by: -1 | 0 | 1) => void): { root: HTMLElement; show(text: string, on: boolean, least: boolean, most: boolean): void } {
  const root = el('div', 'field'), box = el('span', 'transpose'), a = button('step', less, '\u2212', () => step(-1)), v = button('amount', back, '', () => step(0)), z = button('step', more, '+', () => step(1));
  root.append(el('span', 'name', label), box); box.append(a, v, z); root.setAttribute('role', 'group'); root.setAttribute('aria-label', label);
  return { root, show: (text, on, least, most) => { v.textContent = text; v.setAttribute('aria-label', on ? `${text}. ${back}` : text); v.classList.toggle('on', on); a.disabled = least; z.disabled = most; } };
}
const speed = stepper('Speed', 'Slower', 'Faster', 'Back to full speed', (by) => setSpeed(by ? Math.round(((player?.rate ?? 1) + by * SPEED_STEP) * 100) / 100 : 1));
const keyShift = stepper('Transpose', 'Down a semitone', 'Up a semitone', 'Back to the original key', (by) => transpose(by ? semitones + by : 0));
const tick = button('metronome', 'Metronome', '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6.5L3.75 15.75h10.5L12 6.5"/><path class="needle" d="M9 13V2"/></svg><span class="bpm">Metronome</span>', () => { card.settings = { ...settings, metronome: !settings.metronome }; apply(card.settings, true); });
const looper = button('looper', 'Loop four bars from here', '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5V7.5a2.5 2.5 0 0 1 2.5-2.5H15M12.5 2.5L15 5l-2.5 2.5M15 9.5v1a2.5 2.5 0 0 1-2.5 2.5H3M5.5 15.5L3 13l2.5-2.5"/></svg><span>Loop</span>', () => toggleLoop());
const stopLive = button('stop', 'Stop and write the chart', '<span>Stop and write the chart</span>', () => finishLive());
const card = new SettingsCard(settings, (s, done) => apply(s, done)), gear = button('gear', 'Settings', '<svg width="20" height="20" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="9" cy="9" r="5" stroke-width="1.5"/><circle cx="9" cy="9" r="6.6" stroke-width="2.2" stroke-dasharray="2.3 2.884" stroke-dashoffset="1.15"/><circle cx="9" cy="9" r="1.9" stroke-width="1.5"/></svg><span>Settings</span>', () => {});
gear.setAttribute('aria-expanded', 'false'); gear.addEventListener('click', (e) => openCard(!card.root.classList.contains('open'), e.detail === 0));
const gearBox = el('div', 'gearbox'); gearBox.append(gear, card.root);
$('controls').append(playButton, stopLive, speed.root, keyShift.root, looper, tick, gearBox);
function openCard(on: boolean, atOnce = false): void { const r = gear.getBoundingClientRect(); card.open(on, r.bottom + 260 > innerHeight && r.top > 260, atOnce); gear.setAttribute('aria-expanded', String(on)); }
document.addEventListener('pointerdown', (e) => { if (!gearBox.contains(e.target as Node)) openCard(false); }, true);

const metronome = new Metronome(() => (song && player && !player.paused ? { sec: player.time, rate: player.rate, beats: song.beats } : null));
metronome.volume = settings.volume;
let sampled = settings.volume;
function apply(s: Settings, done: boolean): void {
  const before = settings; settings = s; timeline.detailed = s.detailed; timeline.numbers = s.numbers;
  if (done) save('settings', s);
  metronome.volume = s.volume; if (done && s.volume !== sampled) { sampled = s.volume; metronome.sample(); }
  if (s.metronome !== before.metronome) { metronome.stop(); metronome.on = s.metronome && !!song; if (!s.metronome) hang(0); }
  marks();
}
const hang = (swing: number): void => { tick.querySelector<SVGElement>('.needle')!.style.transform = `rotate(${(swing * 24).toFixed(1)}deg)`; };

/** Everything on the controls that says how things stand. */
function marks(): void {
  const rate = player?.rate ?? 1;
  speed.show(`${Math.round(rate * 100)}%`, rate !== 1, rate <= SLOWEST + 0.001, rate >= FASTEST - 0.001);
  keyShift.show(semitones > 0 ? `+${semitones}` : semitones < 0 ? `\u2212${-semitones}` : '0', semitones !== 0, semitones <= -12, semitones >= 12);
  keyShift.root.title = player && player.sounds && !player.shifts ? "Moves the chords. YouTube's sound stays in its own key" : '';
  tick.setAttribute('aria-pressed', String(settings.metronome)); looper.setAttribute('aria-pressed', String(!!loop));
  looper.disabled = !song; card.countable = !!player?.sounds;
  const s = $('song').dataset; s.sound = live ? 'live' : player?.sounds ? 'yes' : 'no'; s.state = live ? 'live' : song ? 'ready' : 'reading';
}
const say = (text: string): void => { if ($('status').textContent !== text) $('status').textContent = text; };

function setSpeed(r: number): void { if (!player) return; player.rate = Math.max(SLOWEST, Math.min(FASTEST, r)); marks(); }
function transpose(n: number): void { semitones = Math.max(-12, Math.min(12, n)); timeline.transpose = semitones; if (player) player.semitones = semitones; marks(); }
function toggleLoop(): void {
  if (!song || !player) return;
  if (loop) loop = line.loop = null; else {
    const bars = song.beats.filter((b) => b.at === 0).map((b) => b.t), i = Math.max(0, bars.findLastIndex((t) => t <= player!.time + 0.05)); if (bars.length < 2) return;
    loop = line.loop = { from: bars[i], to: bars[i + LOOP_BARS] ?? song.to };
  }
  marks();
}

function jump(sec: number, more = false): void { if (!player) return; const waits = metronome.counting; metronome.stop(); if (loop && !more && (sec < loop.from - 0.05 || sec >= loop.to)) { loop = line.loop = null; marks(); } player.seek(sec, more); sheet.follow(); now.follow(); if (waits && !more) void play(); }
async function play(): Promise<void> {
  const p = player; if (!p?.sounds) return;
  sheet.follow();
  if (p.duration && p.time >= p.duration - 0.05) p.seek(loop?.from ?? 0);
  const start = (): void => { p.play().catch((e) => { console.error('play:', e); fail('This sound could not be played.'); }); };
  if (settings.metronome && settings.countIn && song) { const from = metronome.count(song.beats, p.time, p.rate, Math.min(MOST_BEATS, settings.countIn), start); if (from !== null) { p.seek(Math.max(0, from)); return; } }
  start();
}
function toggle(): void { if (metronome.counting) { metronome.stop(); return; } if (player?.paused) void play(); else player?.pause(); }

/** One frame. Only what follows the sound is touched. */
function draw(): void {
  requestAnimationFrame(draw);
  if ($('song').hidden) return;
  if (live) { drawLive(live); return; }
  const p = player; if (!p) return;
  if (loop && !p.paused && p.time >= loop.to) p.seek(loop.from);
  const sec = p.time, on = !p.paused || metronome.counting, said = clock(sec);
  if (heard.textContent !== said) heard.textContent = said;
  const word = on ? 'Pause' : 'Play'; if (playButton.title !== word) { playButton.title = word; playButton.setAttribute('aria-label', word); playButton.classList.toggle('on', on); }
  line.at(sec);
  if (!song) return;
  say(metronome.counting ? 'Counting in...' : reading ? 'Listening again...' : '');
  drawSong(song, sec + ROUNDED_S, p.paused);
}
function drawSong(s: WholeSong, sec: number, paused: boolean): void {
  const near = s.beats.filter((b) => b.t > sec - BEHIND_S && b.t < sec + AHEAD_S), r = s.readings.findLast((q) => q.t <= Math.max(sec, s.from)) ?? null;
  timeline.hearKey(r?.key ?? null);
  const chords = timeline.chords, bars = wide.matches ? 4 : 2;
  if (chart?.chords !== chords || chart.bars !== bars) write(s, chords, bars);
  now.chords(chords, (timeline.at(sec).current ?? chords[0])?.id ?? null, paused); now.strip(barStrip(near, chords.map((c) => c.startSec), sec), still.matches);
  sheet.at(sec, !paused);
  const text = r ? facts(r, semitones) : ''; if ($('facts').textContent !== text) $('facts').textContent = text;
  if (settings.metronome && !still.matches) hang(swingAt(near, sec) ?? 0);
}
/** The whole chart, laid out once for each way of writing it. */
function write(s: WholeSong, chords: ChordView[], bars: number): void {
  chart = { chords, bars, measures: layoutChart(s.beats, chords, -1, s.to, true, bars) };
  about = facts(s.readings.find((q) => q.key && q.bpm) ?? s.readings[0] ?? { t: 0, key: null, bpm: null, meter: null }, semitones);
  $('paper-title').textContent = title; $('paper-about').textContent = about; $('paper').hidden = false;
  const changes = markChanges(chart.measures, s.readings, semitones); if (chart.measures[0]) changes.delete(chart.measures[0].bar);       // those stand under the title
  sheet.show(chart.measures, bars, changes); line.song(chords, s.beats);
}

// --- opening songs --------------------------------------------------------------------------------------------------
/** Goes to the song's screen. Returns whether that song is still the one wanted, to be asked after every wait. */
function enter(name: string): () => boolean {
  const mine = ++visit; leave();
  title = name; $('title').textContent = name; $('facts').textContent = ''; fail('');
  $('home').hidden = true; $('song').hidden = false; $('paper').hidden = true; document.title = `${name} · Chordovan`; scrollTo(0, 0);
  if (history.state !== 'song') history.pushState('song', '');
  marks(); if (wide.matches) $('stage').tabIndex = -1;
  return () => mine === visit;
}
/** Lets go of the song that is open. */
function leave(): void {
  metronome.stop(); metronome.on = false; reader.leave(); reader.live = null; live?.tab.end(); live = null; player?.close(); player = null; song = null; loop = null; chart = null; reading = false; semitones = 0;
  timeline.reset(++epoch); timeline.transpose = 0; now.clear(); now.strip(null, true); sheet.clear(); line.start(1); $('video').hidden = true; $('video').replaceChildren(); openCard(false, true); say(''); marks();
}
function home(problem = ''): void { visit++; leave(); $('song').hidden = true; $('home').hidden = false; document.title = 'Chordovan: every chord, down to the bass'; if (history.state === 'song') history.back(); fail(problem); void list(); }
const fail = (text: string): void => { $('problem').textContent = text; if (text && !$('song').hidden) say(text); };

/** Shows a chart, now or again: the second look comes in where the first one stood. */
function show(s: WholeSong): void {
  const first = !song; song = s; chart = null;
  const at = timeline.key; timeline.reset(++epoch); if (at && !first) timeline.key = at;
  timeline.keys = s.readings.map(({ t, key }) => ({ t, key })); timeline.transpose = semitones; timeline.replace(epoch, s.chords.map((c, i) => ({ id: i + 1, ...c, revised: false })));
  if (first) metronome.on = settings.metronome;
  marks();
}
function begin(p: Player, length: number): void { player = p; p.semitones = semitones; line.start(length); total.textContent = clock(length); marks(); }

/** Reads the sound, unless its chart is known, and paints its picture meanwhile. */
async function readIt(key: string, x: Float32Array, wanted: () => boolean): Promise<void> {
  const known = await reader.find(key); if (!wanted()) return;
  const painted = spectrum(x, CQT_SR).then((s) => { if (wanted()) line.picture(s); });
  if (known) { show(known); return; }
  say('Analyzing...'); reading = true;
  await painted; if (!wanted()) return;                                 // it takes the sound with it
  let looks = 0;
  reader.read(title, x, {
    key, share: (n) => { if (!wanted()) return; line.share(n); say(`Analyzing... ${Math.round(100 * n)}%`); },
    song: (s) => { if (!wanted()) return; if (!s) { reading = false; say("Couldn't read the chords of this song."); return; } looks++; reading = looks < 2; show(s); },
  });
}

async function openSound(bytes: Uint8Array<ArrayBuffer>, name: string, sound: Blob, known?: string): Promise<void> {
  const wanted = enter(name.replace(/\.[a-z\d]{2,4}$/i, '')); say('Opening...');
  const key = known ?? `file:${[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')}`, wav = aiffToWav(bytes);
  let x: Float32Array;
  try { x = await decode(wav ? wav.slice() : bytes); } catch { if (wanted()) home(`${name} could not be opened. It may be damaged, protected, or in a form this browser doesn't know.`); return; }
  if (!wanted()) return;
  const length = x.length / CQT_SR;
  if (length > LONGEST_SONG_S) { home('That is longer than 20 minutes. Cut it into songs and open them one by one.'); return; }
  if (length < 2) { home('That is too short to find chords in.'); return; }
  const plays = wav ? new Blob([wav], { type: 'audio/wav' }) : sound;
  begin(new FilePlayer(plays, length), length);
  void soundStore.save({ key, name, blob: plays, at: Date.now() }).catch((e) => console.error('sounds:', e));
  await readIt(key, x, wanted);
}
async function openFile(f: File): Promise<void> {
  if (f.size > MOST_BYTES) { home('That file is larger than 400 MB.'); return; }
  try { await openSound(new Uint8Array(await f.arrayBuffer()), f.name, f); } catch (e) { console.error('file:', e); home(`${f.name} could not be read.`); }
}
async function openUrl(l: Link & { kind: 'file' }): Promise<void> {
  try {
    const r = await fetch(l.url); if (!r.ok) throw new Error(String(r.status));
    const b = await r.blob(); if (b.size > MOST_BYTES) throw new Error('large');
    await openSound(new Uint8Array(await b.arrayBuffer()), l.name, b);
  } catch (e) { console.error('link:', e); home(`${l.site} doesn't let other sites read that file. Download it and drop it here.`); }
}

async function openYouTube(l: Link & { kind: 'youtube' }): Promise<void> {
  const wanted = enter('YouTube'), box = $('video'), key = `youtube:${l.id}`; box.hidden = false; say('Opening YouTube...');
  let yt: YouTubePlayer | null = null;
  try {
    yt = await YouTubePlayer.open(l.id, box); if (!wanted()) { yt.close(); return; }
    const known = await reader.find(key); if (!wanted()) return;
    if (known) { const kept = (await songStore.all()).find((s) => s.key === key); if (kept?.title) name(kept.title); begin(yt, known.to); show(known); return; }
    say('Loading the song...');
    const runs = await yt.sound((n) => { if (wanted()) say(`Loading the song... ${Math.round(100 * n)}%`); }, (on) => { if (wanted()) say(on ? 'Waiting for the advert to end' : 'Loading the song...'); }); if (!wanted()) return;
    if (yt.title) name(yt.title);
    const x = await decode(assemble(runs)); if (!wanted()) return;
    begin(yt, x.length / CQT_SR); await readIt(key, x, wanted);
  } catch (e) {
    if (!wanted()) return;
    if (player !== yt) yt?.close();
    if (!(e instanceof Unreadable)) console.error('youtube:', e);
    home(); ask(l, e instanceof Unreadable ? e.why : 'other');
  }
  function name(text: string): void { title = text; $('title').textContent = text; document.title = `${text} · Chordovan`; }
}

// --- another tab's sound ----------------------------------------------------------------------------------------------
let asked: Link | null = null;
const dialog = $<HTMLDialogElement>('share');
/** Explains how a song that only plays elsewhere can be read, and starts it. */
function ask(l: Link, why?: 'extension' | 'embed' | 'other'): void {
  asked = l; $('share-problem').textContent = '';
  $('share-title').textContent = `Listen along with ${l.site}`;
  const steps = (...items: (string | Node)[][]): void => $('share-steps').replaceChildren(...items.map((i) => { const li = el('li'); li.append(...i); return li; }));
  if (!canShareTabs()) {
    $('share-why').textContent = `${l.site} doesn't let a website read its sound, and this browser can't share a tab's sound either. Open this page in Chrome or Edge on a computer, or choose a song file.`; steps(); $('share-go').hidden = true;
  } else {
    const link = el('a', '', `Open the song in a new tab`); link.href = l.url; link.target = '_blank'; link.rel = 'noopener';
    const extension = el('a', '', 'extension'); extension.href = '#extension'; extension.addEventListener('click', () => dialog.close());
    $('share-why').replaceChildren(...(why === 'extension' ? ['With the browser ', extension, ', YouTube songs are read whole before they play. Without it, let this page listen while the song plays.'] : why === 'embed' ? ["This video may only play on YouTube itself. If you have the ", extension, ", open the video there and press its button. Otherwise let this page listen."] : why === 'other' ? ["This video couldn't be read. Let this page listen while it plays instead."] : [`${l.site} doesn't let a website read its sound, so let this page listen while the song plays.`]));
    steps([link, ', and pause it at the start.'], ["Come back here, press Share a tab's sound, choose that tab, and leave ", el('b', '', 'Also share tab audio'), ' on.'], ['Play the song. You hear it here 4 seconds late, in time with its chords.']); $('share-go').hidden = false;
  }
  dialog.showModal();
}
$('share-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
$('share-go').addEventListener('click', () => void listen());
async function listen(): Promise<void> {
  const l = asked!, mine = ++epoch, wanted = visit;
  try {
    const tab = await TabSound.open((m, t) => reader.tell(m, t), mine, () => finishLive());
    if (wanted !== visit) { tab.end(); return; }
    dialog.close(); enter(`${l.site}, ${new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`); epoch = mine; timeline.reset(mine);
    live = { tab, news: null, name: l.site }; reader.live = (m) => hearLive(m, mine); marks(); say('Play the song in the other tab');
  } catch (e) {
    const why = e instanceof NoSound ? e.why : 'browser'; if (!(e instanceof NoSound)) console.error('tab:', e);
    $('share-problem').textContent = why === 'refused' ? 'No tab was shared.' : why === 'silent' ? 'That came without sound. Choose a tab, not a window, and turn on "Also share tab audio".' : "This browser couldn't share the tab's sound.";
  }
}
function hearLive(m: News | Fault, mine: number): void {
  if (!live || m.epoch !== mine) return;
  if (m.type === 'fault') { say("Couldn't read the chords."); return; }
  live.news = m; timeline.hearKey(m.key); if (m.events) timeline.replace(mine, m.events);
}
function drawLive({ tab, news }: NonNullable<typeof live>): void {
  const sec = tab.time, chords = timeline.chords, beats: BeatInBar[] = news?.beats ?? [];
  if (!sec || !news) return;
  now.chords(chords, timeline.at(sec).current?.id ?? null, false); now.strip(barStrip(beats, chords.map((c) => c.startSec), sec), still.matches);
  const text = facts({ t: 0, key: news.key, bpm: news.bpm, meter: news.meter }, semitones); if ($('facts').textContent !== text) $('facts').textContent = text;
  say(chords.length ? `Listening, ${clock(sec)}` : 'Play the song in the other tab');
}
/** The song is over: what was heard is read again, whole, and its chart stays. */
function finishLive(): void {
  if (!live) return;
  const x = live.tab.end(), mine = visit, length = x.length / CQT_SR; live = null; reader.live = null; reader.tell({ type: 'finish' });
  if (length < 5) { home('Nothing was heard yet.'); return; }
  timeline.reset(++epoch); now.clear(); now.strip(null, true); $('facts').textContent = ''; begin(new SilentPlayer(length), length);
  void readIt(`tab:${crypto.randomUUID()}`, x, () => mine === visit);
}

// --- the first screen -------------------------------------------------------------------------------------------------
/** Songs read before, the latest first. */
async function list(): Promise<void> {
  const songs = await songStore.all().catch(() => []);
  document.querySelector<HTMLElement>('.recent')!.hidden = !songs.some((s) => s.key);
  $('songs').replaceChildren(...songs.filter((s) => s.key).map((s) => {
    const li = el('li'), open = el('button', 'open'), away = el('button', 'away', 'Remove'), p = s.pieces[0], r = p.readings.find((q) => q.key && q.bpm) ?? p.readings[0];
    open.type = away.type = 'button'; open.append(el('strong', '', s.title || 'Untitled'), el('span', '', [r && facts(r, 0), clock(p.to)].filter(Boolean).join(' · ')));
    open.addEventListener('click', () => void reopen(s.key!, s.title, p)); away.setAttribute('aria-label', `Remove ${s.title}`);
    away.addEventListener('click', () => { if (!away.classList.contains('sure')) { away.classList.add('sure'); away.textContent = 'Remove?'; return; } void Promise.all([songStore.remove(s.id), soundStore.remove(s.key!)]).then(() => { reader.restart(); return list(); }); });
    away.addEventListener('blur', () => { away.classList.remove('sure'); away.textContent = 'Remove'; });
    li.append(open, away); return li;
  }));
}
async function reopen(key: string, name: string, s: WholeSong): Promise<void> {
  if (key.startsWith('youtube:')) { const id = key.slice(8); await openYouTube({ kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}`, site: 'YouTube' }); return; }
  const kept = await soundStore.get(key).catch(() => undefined);
  if (kept) { await openSound(new Uint8Array(await kept.blob.arrayBuffer()), kept.name, kept.blob, key); return; }
  enter(name); begin(new SilentPlayer(s.to), s.to); show(s);
}
$('open').addEventListener('submit', (e) => {
  e.preventDefault(); const l = readLink($<HTMLInputElement>('link').value);
  if (!l) { fail('Paste a full link, such as https://www.youtube.com/watch?v=... or choose a song file.'); $('link').focus(); return; }
  fail(''); if (l.kind === 'youtube') void openYouTube(l); else if (l.kind === 'file') void openUrl(l); else ask(l);
});
const file = $<HTMLInputElement>('file');
$('choose').addEventListener('click', () => file.click());
file.addEventListener('change', () => { const f = file.files?.[0]; file.value = ''; if (f) void openFile(f); });
$('demo')?.addEventListener('click', () => void openUrl({ kind: 'file', url: new URL('demo.mp3', document.baseURI).href, name: 'Down to the Bass (demo).mp3', site: 'This site' }));
let over = 0;
const files = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); over++; $('drop').classList.add('on'); });
addEventListener('dragover', (e) => { if (files(e)) e.preventDefault(); });
addEventListener('dragleave', (e) => { if (files(e) && --over <= 0) { over = 0; $('drop').classList.remove('on'); } });
addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); over = 0; $('drop').classList.remove('on'); dialog.close(); const f = e.dataTransfer!.files[0]; if (f) void openFile(f); });

// --- the rest ---------------------------------------------------------------------------------------------------------
$('back').addEventListener('click', () => home());
$('brand').addEventListener('click', (e) => { e.preventDefault(); if ($('song').hidden) scrollTo(0, 0); else home(); });
addEventListener('popstate', () => { if (!$('song').hidden) home(); });
$('print').addEventListener('click', () => print());
$('copy').addEventListener('click', () => { if (!chart) return; void navigator.clipboard.writeText(chartText(title, about, chart.measures)).then(() => { $('copy').textContent = 'Copied'; }, () => { $('copy').textContent = "Couldn't copy"; }).then(() => setTimeout(() => { $('copy').textContent = 'Copy as text'; }, COPIED_MS)); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') openCard(false, true);
  if ($('song').hidden || dialog.open || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('input, textarea')) return;
  if (e.key === ' ') { if ((e.target as Element).closest('button, a')) return; e.preventDefault(); toggle(); } else if (e.key === 'l') toggleLoop(); else if (e.key === 'm') tick.click(); else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && song && player) {
    e.preventDefault(); const t = player.time, bars = song.beats.filter((b) => b.at === 0).map((b) => b.t), to = e.key === 'ArrowRight' ? bars.find((b) => b > t + 0.05) : bars.findLast((b) => b < t - 0.4) ?? 0; if (to !== undefined) jump(to);
  }
});
// a click must not leave a button holding the keyboard: the space bar belongs to the player
$('song').addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
$<HTMLAnchorElement>('chrome').href = CHROME_STORE ?? CHROME_DOWNLOAD;
$('chrome-how').textContent = CHROME_STORE ? 'From the Chrome Web Store. Also for Edge, Brave and Opera.' : 'Unzip it, open chrome://extensions, turn on Developer mode, and choose Load unpacked. Also for Edge, Brave and Opera.';
if (FIREFOX_STORE) { $<HTMLAnchorElement>('firefox').href = FIREFOX_STORE; $('firefox').textContent = 'Get it for Firefox'; $('firefox-how').textContent = 'From Firefox Add-ons.'; } else $('firefox-how').textContent = 'This page already works in Firefox with song files.';
if (history.state === 'song') history.replaceState(null, '');
marks(); void list(); requestAnimationFrame(draw);
