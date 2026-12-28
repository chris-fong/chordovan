import { ChordEngine } from '../analysis/engine.ts';
import { CQT_SR } from '../analysis/cqt.ts';
import { Resampler } from '../analysis/resample.ts';
import { AdaptiveModel, AveragedModel, type ChordModel, type ModelFrames } from '../model/models.ts';
import type { News } from './messages.ts';
import type { ToNet } from './netWorker.ts';

export type ToWorker = { type: 'start'; sampleRate: number; epoch: number } | { type: 'reset'; epoch: number } | { type: 'samples'; epoch: number; samples: Float32Array; heardSec: number };

const NETWORKS = 5, EVERY = CQT_SR / 4, SLOW_MS = 350, RECENT = 20, BEATS_BACK_S = 30;

/** One network in a worker of its own, so that all five run side by side. */
class RemoteNet implements ChordModel {
  readonly #worker: Worker;
  readonly #waiting = new Map<number, (m: ModelFrames) => void>();
  #id = 0;
  constructor(net: number) {
    this.#worker = new Worker(new URL('netWorker.js', self.location.href), { type: 'module' });
    this.#worker.onmessage = ({ data }: MessageEvent<{ id: number; out: ModelFrames }>) => { this.#waiting.get(data.id)?.(data.out); this.#waiting.delete(data.id); };
    this.#post({ type: 'load', net });
  }
  #post(m: ToNet): void { this.#worker.postMessage(m); }
  run(cqt: Float32Array, frames: number): Promise<ModelFrames> {
    return new Promise((done) => { const id = this.#id++; this.#waiting.set(id, done); this.#post({ type: 'run', id, cqt, frames }); });
  }
}

const nets = Array.from({ length: NETWORKS }, (_, k) => new RemoteNet(k));
const model = new AdaptiveModel(new AveragedModel(nets), nets[0]), engine = new ChordEngine(model);
let resampler = new Resampler(48000, CQT_SR), rate = 48000, epoch = 0, fresh = 0, heard = 0, busy = false, times: number[] = [];

async function read(): Promise<void> {
  if (busy || fresh < EVERY) return;
  busy = true; fresh = 0;
  const began = performance.now(), asked = epoch, events = await engine.update();
  times = [...times, performance.now() - began].slice(-RECENT);
  if (asked === epoch) {
    const { key, bpm, meter } = engine.readingAt(heard), slow = model.usingSmall && times.length === RECENT && [...times].sort((a, b) => a - b)[Math.ceil(0.95 * RECENT) - 1] > SLOW_MS;
    postMessage({ type: 'news', epoch, events, beats: engine.beatsFrom(heard - BEATS_BACK_S), knownUntil: engine.knownUntil, key, bpm, meter, slow } satisfies News);
  }
  busy = false;
  void read();                                      // sound that arrived meanwhile
}

function begin(e: number): void { epoch = e; engine.reset(); resampler = new Resampler(rate, CQT_SR); fresh = 0; heard = 0; }

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') { rate = data.sampleRate; begin(data.epoch); model.reset(); return; }
  if (data.type === 'reset') { begin(data.epoch); return; }
  if (data.epoch !== epoch) return;
  const x = resampler.push(data.samples);
  engine.push(x); fresh += x.length; heard = data.heardSec;
  void read();
};
