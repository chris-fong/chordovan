import SignalsmithStretch from 'signalsmith-stretch';

const FADE_S = 0.03;

/**
 * Shifts pitch without changing speed. At 0 the sound goes through untouched. Both ways take the same time, `latency`
 * seconds, so switching between them never moves the music.
 */
export class PitchShift {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly latency: number;
  readonly #context: BaseAudioContext;
  readonly #stretch: Awaited<ReturnType<typeof SignalsmithStretch>>;
  readonly #dry: GainNode;
  readonly #wet: GainNode;
  #semitones = 0;

  static async create(context: BaseAudioContext, moduleUrl: string, blockMs = 0): Promise<PitchShift> {
    SignalsmithStretch.moduleUrl = moduleUrl;                  // extensions may not load code from a blob, the library's default
    const stretch = await SignalsmithStretch(context, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    if (blockMs) await stretch.configure({ blockMs });
    return new PitchShift(context, stretch, Math.round((await stretch.latency()) * context.sampleRate) / context.sampleRate);
  }

  private constructor(context: BaseAudioContext, stretch: Awaited<ReturnType<typeof SignalsmithStretch>>, latency: number) {
    this.#context = context; this.#stretch = stretch; this.latency = latency;
    this.input = context.createGain(); this.output = context.createGain(); this.#dry = context.createGain(); this.#wet = context.createGain();
    const wait = context.createDelay(1);
    wait.delayTime.value = latency; this.#wet.gain.value = 0;
    this.input.connect(wait).connect(this.#dry).connect(this.output);
    this.input.connect(stretch).connect(this.#wet).connect(this.output);
    void stretch.schedule({ active: true, semitones: 0 });          // always warm, so turning it on leaves no gap
  }

  set semitones(n: number) {
    if (n === this.#semitones) return;
    const now = this.#context.currentTime, wasOff = this.#semitones === 0;
    this.#semitones = n;
    if (n !== 0) void this.#stretch.schedule({ active: true, semitones: n, output: now });
    const start = now + (wasOff ? this.latency : 0);              // the new pitch takes that long to come out
    for (const [gain, to] of [[this.#dry.gain, n === 0 ? 1 : 0], [this.#wet.gain, n === 0 ? 0 : 1]] as const) { gain.cancelScheduledValues(now); gain.setValueAtTime(gain.value, now); gain.setTargetAtTime(to, start, FADE_S / 3); }
  }
}
