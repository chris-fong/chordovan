import { clampSemitones } from '../analysis/transpose.ts';
import type { Captured, FromProcessor, ToProcessor } from '../audio/delayProcessor.ts';
import { PitchShift } from '../audio/pitchShift.ts';
import { CaptureWatch } from './captureWatch.ts';
import { DELAY_S, type Fault, type FromPage, type News, PORT, type StartReply, type Status, type ToBackground, type ToOffscreen, type ToPage } from './messages.ts';
import { Session } from './session.ts';
import type { ToWorker } from './worker.ts';

/** The same on every computer: a headset that runs at 16 kHz would otherwise cost the chords their upper half. */
const RATE = 48000, CLOCK_EVERY_MS = 250, SAVE_LIMIT_MS = 1000;

/** Plays one tab's sound late, and reports to the panel on that tab. */
class Player {
  readonly #session: Session;
  readonly #tabId: number;
  readonly #watch = new CaptureWatch(Date.now());
  #page: chrome.runtime.Port | null = null;
  #node: AudioWorkletNode | null = null;
  #context: AudioContext | null = null;
  #stream: MediaStream | null = null;
  #status: Status = 'listening';
  #paused = false;
  #shift: PitchShift | null = null;
  readonly #worker = new Worker(new URL('worker.js', location.href), { type: 'module' });
  #heardSec = 0;
  #ended = false;
  #clockAt = 0;
  #slow = false;
  #failed = false;                             // no chords, sound only

  constructor(tabId: number, epoch: number) { this.#tabId = tabId; this.#session = new Session({ activeTab: tabId, epoch }); }

  async start(streamId: string): Promise<void> {
    this.#stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } } as unknown as MediaTrackConstraints,
    });
    this.#stream.getAudioTracks()[0].addEventListener('ended', () => this.#end());
    const context = this.#context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule('delayProcessor.js');
    const shift = this.#shift = await PitchShift.create(context, new URL('stretch.js', location.href).href);
    await context.resume();
    if (context.state !== 'running') throw new Error('the browser did not let the sound start');
    const node = this.#node = new AudioWorkletNode(context, 'delay', {
      numberOfInputs: 1, outputChannelCount: [2], processorOptions: { delayS: DELAY_S - shift.latency, epoch: this.#session.epoch },
    });
    node.port.onmessage = ({ data }: MessageEvent<FromProcessor>) => { if (data.type === 'captured') this.#captured(data); else this.#pause(false); };
    this.#worker.onmessage = ({ data }: MessageEvent<News | Fault>) => { if (data.type === 'news') this.#news(data); else if (data.epoch === this.#session.epoch) this.#fail(); };
    this.#worker.onerror = () => this.#fail();
    this.#ask({ type: 'start', sampleRate: context.sampleRate, epoch: this.#session.epoch });
    context.createMediaStreamSource(this.#stream).connect(node).connect(shift.input);
    shift.output.connect(context.destination);
    setInterval(() => {
      const fault = this.#paused ? null : this.#watch.check(Date.now());
      if (fault === 'blocked') this.#set('blocked');
      if (fault) this.#end();
    }, 1000);
  }

  attach(port: chrome.runtime.Port): void {
    if (port.sender?.tab?.id !== this.#tabId) return;
    this.#page = port;
    this.#ask({ type: 'remember', on: !port.sender.tab.incognito });
    port.onMessage.addListener((m: FromPage) => this.#fromPage(m));
    port.onDisconnect.addListener(() => { if (this.#page === port) this.#end(); });      // closed or navigated away
    this.#send({ type: 'status', status: this.#status });
    this.#clock();
  }

  #captured({ epoch, samples, played }: Captured): void {
    this.#watch.block(samples, Date.now());
    if (epoch !== this.#session.epoch) return;
    const { sampleRate, outputLatency } = this.#context!;
    this.#heardSec = Math.max(0, played / sampleRate - this.#shift!.latency - (outputLatency || 0));
    this.#ask({ type: 'samples', epoch, samples, heardSec: this.#heardSec }, [samples.buffer as ArrayBuffer]);
    if (this.#status === 'listening' && played > 0) { this.#set(this.#slow ? 'slow' : 'playing'); this.#clock(); } else if (Date.now() - this.#clockAt >= CLOCK_EVERY_MS) this.#clock();
  }

  #fail(): void { this.#failed = true; this.#set('failed'); }

  #news(n: News): void {
    if (n.epoch !== this.#session.epoch) return;
    if (this.#failed) { this.#failed = false; this.#set(this.#paused ? 'paused' : this.#heardSec > 0 ? 'playing' : 'listening'); }
    this.#slow = n.slow;
    if (this.#status === 'playing' && n.slow) this.#set('slow'); else if (this.#status === 'slow' && !n.slow) this.#set('playing');
    this.#send(n);
  }

  #clock(): void {
    this.#clockAt = Date.now();
    this.#send({ type: 'clock', epoch: this.#session.epoch, sec: this.#heardSec, at: this.#clockAt, running: this.#status === 'playing' || this.#status === 'slow' });
  }

  #fromPage(m: FromPage): void {
    if (m.type === 'playing') { this.#watch.playing = m.value === true; return; }
    if (m.type === 'transpose') { this.#shift!.semitones = clampSemitones(m.semitones); return; }
    if (m.type === 'close') { this.#end(); return; }
    if (m.type === 'title') { this.#ask({ type: 'title', text: m.text, sure: m.sure }); return; }
    if (m.event === 'loop') { this.#ask({ type: 'loop' }); return; }
    this.#session.onMedia(m.event);
    if (m.event === 'seek') {
      this.#tell({ type: 'flush', epoch: this.#session.epoch }); this.#ask({ type: 'reset', epoch: this.#session.epoch }); this.#heardSec = 0;
      if (!this.#paused) this.#set('listening');
      this.#clock();
      return;
    }
    this.#pause(m.event === 'pause');
  }

  #pause(on: boolean): void {
    this.#paused = on;
    this.#tell({ type: on ? 'pause' : 'resume' });
    this.#set(on ? 'paused' : this.#heardSec > 0 ? 'playing' : 'listening');
    this.#clock();
  }

  #ask(m: ToWorker, transfer: Transferable[] = []): void { this.#worker.postMessage(m, transfer); }
  #tell(m: ToProcessor): void { this.#node?.port.postMessage(m); }
  #send(m: ToPage): void { try { this.#page?.postMessage(m); } catch { /* the page has gone */ } }
  #set(wanted: Status): void { const status = this.#failed && wanted !== 'blocked' ? 'failed' : wanted; if (status !== this.#status) { this.#status = status; this.#send({ type: 'status', status }); } }

  #end(): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#stream?.getTracks().forEach((t) => t.stop());          // hands the sound back to the tab at once
    void this.#context?.close();
    // give the song map a moment to be written before this page is closed
    const close = (): void => { clearTimeout(timer); void chrome.runtime.sendMessage({ to: 'background', type: 'ended', tabId: this.#tabId } satisfies ToBackground); }, timer = setTimeout(close, SAVE_LIMIT_MS);
    this.#worker.onmessage = ({ data }: MessageEvent<{ type: string }>) => { if (data.type === 'saved') close(); };
    this.#ask({ type: 'finish' });
  }
}

let player: Player | null = null;
chrome.runtime.onConnect.addListener((port) => { if (port.name === PORT) player?.attach(port); });
chrome.runtime.onMessage.addListener((m: ToOffscreen, _sender, reply: (r: StartReply) => void) => {
  if (m.to !== 'offscreen') return;
  player = new Player(m.tabId, m.epoch);
  player.start(m.streamId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true;
});
