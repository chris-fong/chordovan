import { PitchShift } from '../audio/pitchShift.ts';

/** Whatever plays the song. Times are in seconds of the song. */
export interface Player {
  readonly duration: number;
  /** The place being heard. */
  readonly time: number;
  readonly paused: boolean;
  /** Can be played at all; a chart opened without its sound cannot. */
  readonly sounds: boolean;
  /** Can move the sound itself to another key. */
  readonly shifts: boolean;
  rate: number;
  semitones: number;
  play(): Promise<void>;
  pause(): void;
  /** `more` while the user is still dragging. */
  seek(sec: number, more?: boolean): void;
  close(): void;
}

/** A sound file of the user's own. */
export class FilePlayer implements Player {
  readonly sounds = true;
  readonly shifts = true;
  readonly #audio = new Audio();
  readonly #url: string;
  #context: AudioContext | null = null;
  #shift: Promise<PitchShift> | null = null;
  #late = 0;
  #semitones = 0;

  constructor(sound: Blob, readonly duration: number) { this.#url = URL.createObjectURL(sound); this.#audio.preload = 'auto'; this.#audio.src = this.#url; }

  get time(): number { return Math.max(0, this.#audio.currentTime - (this.#audio.paused ? 0 : this.#late * this.#audio.playbackRate)); }
  get paused(): boolean { return this.#audio.paused; }
  get rate(): number { return this.#audio.playbackRate; }
  set rate(r: number) { this.#audio.playbackRate = r; }
  get semitones(): number { return this.#semitones; }
  /** The sound goes through the shifter only once another key is asked for. */
  set semitones(n: number) {
    this.#semitones = n;
    if (n && !this.#shift) this.#shift = this.#build();
    void this.#shift?.then((s) => { s.semitones = this.#semitones; }, (e) => console.error('transpose:', e));
  }

  async #build(): Promise<PitchShift> {
    const context = this.#context = new AudioContext({ latencyHint: 'interactive' }), shift = await PitchShift.create(context, new URL('stretch.js', document.baseURI).href);
    context.createMediaElementSource(this.#audio).connect(shift.input); shift.output.connect(context.destination);
    if (context.state === 'suspended') await context.resume();
    this.#late = shift.latency + (context.outputLatency || context.baseLatency || 0);
    return shift;
  }

  async play(): Promise<void> { if (this.#context?.state === 'suspended') await this.#context.resume(); await this.#audio.play(); }
  pause(): void { this.#audio.pause(); }
  seek(sec: number): void { this.#audio.currentTime = Math.max(0, Math.min(this.duration, sec)); }
  close(): void { this.#audio.pause(); this.#audio.removeAttribute('src'); this.#audio.load(); URL.revokeObjectURL(this.#url); void this.#context?.close(); }
}

/** A chart without its sound: one can still walk through it. */
export class SilentPlayer implements Player {
  readonly paused = true;
  readonly sounds = false;
  readonly shifts = false;
  time = 0;
  rate = 1;
  semitones = 0;
  constructor(readonly duration: number) {}
  async play(): Promise<void> { /* nothing to play */ }
  pause(): void { /* nor to stop */ }
  seek(sec: number): void { this.time = Math.max(0, Math.min(this.duration, sec)); }
  close(): void { /* nothing is held */ }
}
