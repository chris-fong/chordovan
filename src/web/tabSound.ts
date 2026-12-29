import { CQT_SR } from '../analysis/cqt.ts';
import { Resampler } from '../analysis/resample.ts';
import type { FromProcessor } from '../audio/delayProcessor.ts';
import { DELAY_S, LONGEST_SONG_S } from '../extension/messages.ts';
import type { ToWorker } from '../extension/worker.ts';

const RATE = 48000;
/** Why a tab cannot be heard: this browser cannot share one's sound, the user said no, or it came without sound. */
export class NoSound extends Error { constructor(readonly why: 'browser' | 'refused' | 'silent') { super(why); } }
export const canShareTabs = (): boolean => !!navigator.mediaDevices?.getDisplayMedia && 'suppressLocalAudioPlayback' in (navigator.mediaDevices.getSupportedConstraints?.() ?? {});

/**
 * Listens to another tab that the user chooses. Its sound is played here a few seconds late, so that every chord is known
 * when it is heard; and it is remembered until the end, when the whole is read once more.
 */
export class TabSound {
  readonly #context: AudioContext;
  readonly #stream: MediaStream;
  readonly #heard: Float32Array[] = [];
  #length = 0;
  #sec = 0;
  #at = 0;
  #over = false;
  /** What the user chose, as the browser calls it. */
  readonly name: string;

  static async open(tell: (m: ToWorker, transfer?: Transferable[]) => void, epoch: number, over: () => void): Promise<TabSound> {
    if (!canShareTabs()) throw new NoSound('browser');
    const wants = { video: true, audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude', systemAudio: 'exclude' };
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getDisplayMedia(wants as DisplayMediaStreamOptions); } catch { throw new NoSound('refused'); }
    for (const t of stream.getVideoTracks()) t.stop();                    // only the sound is wanted
    if (!stream.getAudioTracks().length) throw new NoSound('silent');
    const context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule(new URL('delayProcessor.js', document.baseURI).href); await context.resume();
    return new TabSound(stream, context, tell, epoch, over);
  }

  private constructor(stream: MediaStream, context: AudioContext, tell: (m: ToWorker, transfer?: Transferable[]) => void, epoch: number, over: () => void) {
    this.#stream = stream; this.#context = context;
    const track = stream.getAudioTracks()[0], down = new Resampler(RATE, CQT_SR), node = new AudioWorkletNode(context, 'delay', { numberOfInputs: 1, outputChannelCount: [2], processorOptions: { delayS: DELAY_S, epoch } });
    this.name = track.label; track.addEventListener('ended', () => { if (!this.#over) over(); });
    tell({ type: 'start', sampleRate: RATE, epoch });
    node.port.onmessage = ({ data }: MessageEvent<FromProcessor>) => {
      if (data.type !== 'captured' || this.#over) return;
      const kept = down.push(data.samples).slice(); this.#heard.push(kept); this.#length += kept.length;
      this.#sec = Math.max(0, data.played / RATE - (context.outputLatency || 0)); this.#at = performance.now();
      tell({ type: 'samples', epoch, samples: data.samples, heardSec: this.#sec }, [data.samples.buffer as ArrayBuffer]);
      if (this.#length > LONGEST_SONG_S * CQT_SR) over();
    };
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
  }

  /** The second being heard now, 0 until the first sound comes through. */
  get time(): number { return this.#sec && this.#sec + Math.min(0.5, (performance.now() - this.#at) / 1000); }

  /** Stops, gives the tab its own sound back, and returns everything that was heard, mono at 22.05 kHz. */
  end(): Float32Array {
    this.#over = true;
    for (const t of this.#stream.getTracks()) t.stop();
    void this.#context.close();
    const all = new Float32Array(this.#length); let at = 0;
    for (const p of this.#heard) { all.set(p, at); at += p.length; }
    return all;
  }
}
