import { DelayLine } from './delayLine.ts';
import { PausedSound } from './pausedSound.ts';

export type ToProcessor = { type: 'pause' } | { type: 'resume' } | { type: 'flush'; epoch: number };
/** Mono sound kept by the buffer, and the frame now at the speakers. */
export interface Captured { type: 'captured'; epoch: number; samples: Float32Array; played: number }
/** Sound kept coming while paused, so the buffer has started again by itself. */
export type FromProcessor = Captured | { type: 'woke' };

const BATCH = 1024, FADE_S = 0.01;

/** Audio thread: delays the sound and hands a mono copy to the page. */
class DelayProcessor extends AudioWorkletProcessor {
  readonly #line: DelayLine;
  readonly #paused = new PausedSound(sampleRate);
  #epoch: number;
  #batch = new Float32Array(BATCH);
  #filled = 0;

  constructor(options: AudioWorkletNodeOptions) {
    super();
    const { delayS, epoch } = options.processorOptions as { delayS: number; epoch: number };
    this.#epoch = epoch;
    this.#line = new DelayLine(2, Math.round(delayS * sampleRate), Math.round(FADE_S * sampleRate));
    this.port.onmessage = ({ data }: MessageEvent<ToProcessor>) => {
      if (data.type === 'pause') { this.#paused.reset(); this.#line.pause(); }
      else if (data.type === 'resume') this.#line.resume();
      else { const paused = !this.#line.accepting; this.#line.flush(); if (paused) this.#line.pause(); this.#epoch = data.epoch; this.#filled = 0; }
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0], left = input[0], right = input[1] ?? left, accepting = this.#line.accepting;
    this.#line.process(left ? [left, right] : [], outputs[0]);
    if (accepting) {
      for (let i = 0; i < outputs[0][0].length; i++) {
        this.#batch[this.#filled++] = left ? (left[i] + right[i]) / 2 : 0;      // the average, as the chord model was trained on
        if (this.#filled === BATCH) this.#send();
      }
    } else if (this.#paused.hear(left)) { this.#paused.reset(); this.#line.resume(); this.port.postMessage({ type: 'woke' } satisfies FromProcessor); }
    return true;
  }

  #send(): void {
    const samples = this.#batch;
    this.port.postMessage({ type: 'captured', epoch: this.#epoch, samples, played: this.#line.playedFrames } satisfies Captured, [samples.buffer]);
    this.#batch = new Float32Array(BATCH);
    this.#filled = 0;
  }
}

registerProcessor('delay', DelayProcessor);
