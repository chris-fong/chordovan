import type { Captured, ToProcessor } from '../audio/delayProcessor.ts';
import { CaptureWatch } from './captureWatch.ts';
import { DELAY_S, type FromPage, PORT, type StartReply, type Status, type ToBackground, type ToOffscreen, type ToPage } from './messages.ts';
import { Session } from './session.ts';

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

  constructor(tabId: number, epoch: number) { this.#tabId = tabId; this.#session = new Session({ activeTab: tabId, epoch }); }

  async start(streamId: string): Promise<void> {
    this.#stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } } as unknown as MediaTrackConstraints,
    });
    this.#stream.getAudioTracks()[0].addEventListener('ended', () => this.#end());
    const context = this.#context = new AudioContext();
    await context.audioWorklet.addModule('delayProcessor.js');
    await context.resume();
    if (context.state !== 'running') throw new Error('the browser did not let the sound start');
    const node = this.#node = new AudioWorkletNode(context, 'delay', {
      numberOfInputs: 1, outputChannelCount: [2], processorOptions: { delayS: DELAY_S, epoch: this.#session.epoch },
    });
    node.port.onmessage = ({ data }: MessageEvent<Captured>) => this.#captured(data);
    context.createMediaStreamSource(this.#stream).connect(node).connect(context.destination);
    setInterval(() => {
      const fault = this.#paused ? null : this.#watch.check(Date.now());
      if (fault === 'blocked') this.#set('blocked');
      if (fault) this.#end();
    }, 1000);
  }

  attach(port: chrome.runtime.Port): void {
    if (port.sender?.tab?.id !== this.#tabId) return;
    this.#page = port;
    port.onMessage.addListener((m: FromPage) => this.#fromPage(m));
    port.onDisconnect.addListener(() => { if (this.#page === port) this.#end(); });      // closed or navigated away
    this.#send({ type: 'status', status: this.#status });
  }

  #captured({ epoch, samples, played }: Captured): void {
    this.#watch.block(samples, Date.now());
    if (epoch !== this.#session.epoch) return;
    if (this.#status === 'listening' && played > 0) this.#set('playing');
  }

  #fromPage(m: FromPage): void {
    if (m.type === 'playing') { this.#watch.playing = m.value === true; return; }
    this.#session.onMedia(m.event);
    if (m.event === 'seek') { this.#tell({ type: 'flush', epoch: this.#session.epoch }); if (!this.#paused) this.#set('listening'); return; }
    this.#paused = m.event === 'pause';
    this.#tell({ type: this.#paused ? 'pause' : 'resume' });
    this.#set(this.#paused ? 'paused' : 'listening');           // back to 'playing' with the next sound
  }

  #tell(m: ToProcessor): void { this.#node?.port.postMessage(m); }
  #send(m: ToPage): void { try { this.#page?.postMessage(m); } catch { /* the page has gone */ } }
  #set(status: Status): void { if (status !== this.#status) { this.#status = status; this.#send({ type: 'status', status }); } }

  #end(): void {
    this.#stream?.getTracks().forEach((t) => t.stop());          // hands the sound back to the tab at once
    void this.#context?.close();
    void chrome.runtime.sendMessage({ to: 'background', type: 'ended', tabId: this.#tabId } satisfies ToBackground);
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
