import { ChordEngine } from '../analysis/engine.ts';
import { CQT_SR } from '../analysis/cqt.ts';
import { Resampler } from '../analysis/resample.ts';
import { AdaptiveModel, AveragedModel } from '../model/models.ts';
import { Learner } from '../songs/learner.ts';
import { readSong } from '../songs/readSong.ts';
import { MAP_VERSION, type Piece, type SongMap } from '../songs/songMap.ts';
import { songStore } from '../songs/store.ts';
import { type NetPort, RemoteNet } from '../model/remoteNet.ts';
import type { Fault, News, WholeSong } from './messages.ts';

export type ToWorker = { type: 'start'; sampleRate: number; epoch: number } | { type: 'reset'; epoch: number } | { type: 'samples'; epoch: number; samples: Float32Array; heardSec: number }
  | { type: 'title'; text: string; sure: boolean } | { type: 'remember'; on: boolean } | { type: 'loop' } | { type: 'finish' }
  | { type: 'find'; key: string } | { type: 'read'; key: string; title: string; x: Float32Array };
/** What it says about whole songs. `share` is 0 to 1. */
export type AboutSong = { type: 'found'; key: string; song: WholeSong | null } | { type: 'song'; key: string; song: WholeSong | null } | { type: 'share'; key: string; share: number };

const NETWORKS = 5, EVERY = CQT_SR / 4, SLOW_MS = 350, RECENT = 20, GIVE_UP_AFTER = 3;

const nets = Array.from({ length: NETWORKS }, (_, k) => new RemoteNet(new Worker(new URL('netWorker.js', self.location.href), { type: 'module' }) as unknown as NetPort, k));
const full = new AveragedModel(nets), model = new AdaptiveModel(full, nets[0]), engine = new ChordEngine(model);
// Nothing is written until the page has said that this is not a private window
const writes = new Set<Promise<unknown>>();
let remember = false;
const write = (work: () => Promise<unknown>): void => { if (!remember) return; const p = work().catch((e) => console.error('songs:', e)).finally(() => writes.delete(p)); writes.add(p); };
const learner = new Learner([], { save: (s: SongMap) => write(() => songStore.save(s)), remove: (id) => write(() => songStore.remove(id)) });
const ready = songStore.all().then((all) => learner.know(all), (e) => console.error('songs:', e));

let title = '', sent = '';
let resampler = new Resampler(48000, CQT_SR), rate = 48000, epoch = 0, fresh = 0, heard = 0, busy = false, times: number[] = [], failures = 0;

const tell = (m: AboutSong): void => postMessage(m), bare = ({ prints: _, ...song }: SongMap['pieces'][number]): WholeSong => song;
let wanted = '';
/**
 * Reads a song from end to end. It is shown after the first look and again, corrected, after the second; only then is it
 * saved. A song asked for later takes its place.
 */
async function readWhole(key: string, title: string, x: Float32Array): Promise<void> {
  wanted = key;
  class Replaced extends Error {}
  let first: Piece | null = null;
  const share = (s: number): void => { if (wanted !== key) throw new Replaced(); if (!first) tell({ type: 'share', key, share: s }); }, show = (p: Piece): void => tell({ type: 'song', key, song: bare(p) });
  try {
    const piece = await readSong(full, x, share, (p) => { first = p; show(p); }).catch((e) => { if (e instanceof Replaced) throw e; console.error('chords:', e); return first ?? readSong(nets[0], x, share); });
    learner.add({ id: crypto.randomUUID(), key, version: MAP_VERSION, title, heardAt: Date.now(), pieces: [piece] });
    if (piece !== first) show(piece);
  } catch (e) { if (e instanceof Replaced) return; console.error('song:', e); tell({ type: 'song', key, song: null }); }
}

async function read(): Promise<void> {
  if (busy || fresh < EVERY) return;
  busy = true; fresh = 0;
  const asked = epoch;
  try {
    const began = performance.now(), events = await engine.update();
    times = [...times, performance.now() - began].slice(-RECENT); failures = 0;
    if (asked === epoch) {
      learner.learn(events, engine);
      const { events: chords, beats, knownUntil, reading } = learner.view(heard, engine), slow = model.usingSmall && times.length === RECENT && [...times].sort((a, b) => a - b)[Math.ceil(0.95 * RECENT) - 1] > SLOW_MS;
      const now = chords.map((e) => `${e.id} ${e.startSec} ${e.label?.root} ${e.label?.quality} ${e.label?.bass}`).join(), changed = now !== sent;
      sent = now;
      postMessage({ type: 'news', epoch, events: changed ? chords : null, beats, knownUntil, ...reading, slow } satisfies News);
    }
  } catch (e) {
    console.error('chords:', e);
    if (++failures === GIVE_UP_AFTER) postMessage({ type: 'fault', epoch } satisfies Fault);
  } finally { busy = false; }
  void read();                                      // sound that arrived meanwhile
}

function begin(e: number): void { learner.begin(title); epoch = e; sent = '-'; engine.reset(); resampler = new Resampler(rate, CQT_SR); fresh = 0; heard = 0; failures = 0; model.reset(); }

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') { rate = data.sampleRate; begin(data.epoch); return; }
  if (data.type === 'reset') { begin(data.epoch); return; }
  if (data.type === 'title') { title = data.text; learner.title(title, data.sure); return; }
  if (data.type === 'remember') { remember = data.on; return; }
  if (data.type === 'loop') { learner.split(); return; }
  if (data.type === 'find') { void ready.then(() => { const s = learner.named(data.key); if (s) learner.add({ ...s, id: s.id, heardAt: Date.now() }); tell({ type: 'found', key: data.key, song: s && bare(s.pieces[0]) }); }); return; }
  if (data.type === 'read') { void readWhole(data.key, data.title, data.x); return; }
  if (data.type === 'finish') { learner.finish(); void Promise.all(writes).then(() => postMessage({ type: 'saved' })); return; }
  if (data.epoch !== epoch) return;
  const x = resampler.push(data.samples);
  engine.push(x); learner.hear(engine.takePrints()); fresh += x.length; heard = data.heardSec;
  void read();
};
