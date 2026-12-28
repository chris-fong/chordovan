import type { Click } from '../extension/clickPlanner.ts';

const LEVEL = 0.62, SMOOTH_S = 0.02, LENGTH_S = 0.06, LATE_S = 0.02;

/** A short knock on wood. Its overtones fit no key, so it never sounds like a wrong note. */
function knock(context: BaseAudioContext, hz: number, level: number): AudioBuffer {
  const rate = context.sampleRate, buffer = context.createBuffer(1, Math.round(LENGTH_S * rate), rate), x = buffer.getChannelData(0);
  for (let i = 0; i < x.length; i++) { const t = i / rate; x[i] = level * Math.min(1, t / 0.0005) * (Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / 0.011) + 0.45 * Math.sin(2 * Math.PI * 2.41 * hz * t) * Math.exp(-t / 0.005)); }
  return buffer;
}

/** Plays the metronome's clicks at given wall-clock times. */
export class Clicker {
  readonly #context = new AudioContext({ latencyHint: 'interactive' });
  readonly #first = knock(this.#context, 1950, LEVEL);
  readonly #other = knock(this.#context, 1240, LEVEL * 0.7);
  readonly #volume = this.#context.createGain();
  #waiting: { node: AudioBufferSourceNode; at: number }[] = [];

  /** `volume` is 0 to 1, as it feels to the ear. */
  play(clicks: Click[], drop: boolean, volume: number): void {
    const c = this.#context;
    this.#volume.gain.setTargetAtTime(volume ** 2, c.currentTime, SMOOTH_S);
    if (c.state === 'suspended') void c.resume();
    if (drop) for (const w of this.#waiting) if (w.at > c.currentTime) w.node.stop();
    this.#waiting = drop ? [] : this.#waiting.filter((w) => w.at > c.currentTime);
    for (const { wall, first } of clicks) {
      const at = c.currentTime + (wall - Date.now()) / 1000 - (c.outputLatency || c.baseLatency || 0);
      if (at < c.currentTime - LATE_S) continue;                      // too late to be of any use
      const node = c.createBufferSource(); node.buffer = first ? this.#first : this.#other; node.connect(this.#volume); node.start(Math.max(at, c.currentTime)); this.#waiting.push({ node, at });
    }
  }
  constructor() { this.#volume.gain.value = 0; this.#volume.connect(this.#context.destination); }
  close(): void { this.play([], true, 0); void this.#context.close(); }
}
