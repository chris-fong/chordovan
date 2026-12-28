import { ChordEngine } from '../analysis/engine.ts';
import { CQT_SR } from '../analysis/cqt.ts';
import { Resampler } from '../analysis/resample.ts';
import { AdaptiveModel, AveragedModel } from '../model/models.ts';
import { type NetPort, RemoteNet } from '../model/remoteNet.ts';
import type { Fault, News } from './messages.ts';

export type ToWorker = { type: 'start'; sampleRate: number; epoch: number } | { type: 'reset'; epoch: number } | { type: 'samples'; epoch: number; samples: Float32Array; heardSec: number };

const NETWORKS = 5, EVERY = CQT_SR / 4, SLOW_MS = 350, RECENT = 20, BEATS_BACK_S = 30, GIVE_UP_AFTER = 3;

const nets = Array.from({ length: NETWORKS }, (_, k) => new RemoteNet(new Worker(new URL('netWorker.js', self.location.href), { type: 'module' }) as unknown as NetPort, k));
const model = new AdaptiveModel(new AveragedModel(nets), nets[0]), engine = new ChordEngine(model);
let resampler = new Resampler(48000, CQT_SR), rate = 48000, epoch = 0, fresh = 0, heard = 0, busy = false, times: number[] = [], failures = 0;

async function read(): Promise<void> {
  if (busy || fresh < EVERY) return;
  busy = true; fresh = 0;
  const asked = epoch;
  try {
    const began = performance.now(), events = await engine.update();
    times = [...times, performance.now() - began].slice(-RECENT); failures = 0;
    if (asked === epoch) {
      const { key, bpm, meter } = engine.readingAt(heard), slow = model.usingSmall && times.length === RECENT && [...times].sort((a, b) => a - b)[Math.ceil(0.95 * RECENT) - 1] > SLOW_MS;
      postMessage({ type: 'news', epoch, events, beats: engine.beatsFrom(heard - BEATS_BACK_S), knownUntil: engine.knownUntil, key, bpm, meter, slow } satisfies News);
    }
  } catch (e) {
    console.error('chords:', e);
    if (++failures === GIVE_UP_AFTER) postMessage({ type: 'fault', epoch } satisfies Fault);
  } finally { busy = false; }
  void read();                                      // sound that arrived meanwhile
}

function begin(e: number): void { epoch = e; engine.reset(); resampler = new Resampler(rate, CQT_SR); fresh = 0; heard = 0; failures = 0; model.reset(); }

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') { rate = data.sampleRate; begin(data.epoch); return; }
  if (data.type === 'reset') { begin(data.epoch); return; }
  if (data.epoch !== epoch) return;
  const x = resampler.push(data.samples);
  engine.push(x); fresh += x.length; heard = data.heardSec;
  void read();
};
