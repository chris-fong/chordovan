declare module 'signalsmith-stretch' {
  interface StretchNode extends AudioWorkletNode {
    latency(): Promise<number>;
    configure(options: { blockMs?: number; intervalMs?: number }): Promise<unknown>;
    schedule(change: { active?: boolean; semitones?: number; output?: number }): Promise<unknown>;
  }
  const SignalsmithStretch: { (context: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>; moduleUrl?: string };
  export default SignalsmithStretch;
}
