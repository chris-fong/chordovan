import { clampSemitones } from '../analysis/transpose.ts';
import { Clicker } from '../audio/clicker.ts';
import type { Captured, FromProcessor, ToProcessor } from '../audio/delayProcessor.ts';
import { PitchShift } from '../audio/pitchShift.ts';
import { CaptureWatch } from './captureWatch.ts';
import { assemble, UnknownSound } from '../songs/container.ts';
import { CQT_SR } from '../analysis/cqt.ts';
import { type CaptureReply, DELAY_S, type Fault, LOADED, type FromPage, type News, PORT, type StartReply, type Status, type ToBackground, type ToOffscreen, type ToPage } from './messages.ts';
import { Session } from './session.ts';
import type { AboutSong, ToWorker } from './worker.ts';

/** The same on every computer: a headset that runs at 16 kHz would otherwise cost the chords their upper half. */
const RATE = 48000, CLOCK_EVERY_MS = 250, SAVE_LIMIT_MS = 1000;

const captureTab = async (tabId: number): Promise<MediaStream> => {
  const reply: CaptureReply = await chrome.runtime.sendMessage({ to: 'background', type: 'capture', tabId } satisfies ToBackground);
  if (!('streamId' in reply)) throw new Error(reply?.error ?? 'no answer');
  return navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: reply.streamId } } as unknown as MediaTrackConstraints });
};

/** Where a song cannot be read beforehand: plays the tab's sound late, and reports to the panel on that tab. */
class Player {
  readonly #session: Session;
  readonly #send: (m: ToPage) => void;
  readonly #over: () => void;
  readonly #watch = new CaptureWatch(Date.now());
  #node: AudioWorkletNode | null = null;
  #context: AudioContext | null = null;
  #stream: MediaStream | null = null;
  #status: Status = 'listening';
  #paused = false;
  #shift: PitchShift | null = null;
  readonly #worker: Worker;
  #heardSec = 0;
  #clockAt = 0;
  #slow = false;
  #failed = false;                             // no chords, sound only

  constructor(tabId: number, epoch: number, worker: Worker, send: (m: ToPage) => void, over: () => void) { this.#worker = worker; this.#send = send; this.#over = over; this.#session = new Session({ activeTab: tabId, epoch }); }

  async start(stream: MediaStream): Promise<void> {
    this.#stream = stream;
    stream.getAudioTracks()[0].addEventListener('ended', () => this.#over());
    const context = this.#context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule('delayProcessor.js');
    const shift = this.#shift = await PitchShift.create(context, new URL('stretch.js', location.href).href);
    await context.resume();
    if (context.state !== 'running') throw new Error('the browser did not let the sound start');
    const node = this.#node = new AudioWorkletNode(context, 'delay', {
      numberOfInputs: 1, outputChannelCount: [2], processorOptions: { delayS: DELAY_S - shift.latency, epoch: this.#session.epoch },
    });
    node.port.onmessage = ({ data }: MessageEvent<FromProcessor>) => { if (data.type === 'captured') this.#captured(data); else this.#pause(false); };
    this.#ask({ type: 'start', sampleRate: context.sampleRate, epoch: this.#session.epoch });
    context.createMediaStreamSource(stream).connect(node).connect(shift.input);
    shift.output.connect(context.destination);
    setInterval(() => {
      const fault = this.#paused ? null : this.#watch.check(Date.now());
      if (fault === 'blocked') this.#set('blocked');
      if (fault) this.#over();
    }, 1000);
    this.#send({ type: 'status', status: this.#status });
    this.#clock();
  }

  /** What the worker says of the live reading. */
  hear(m: News | Fault): void { if (m.type === 'news') this.#news(m); else if (m.epoch === this.#session.epoch) this.fail(); }

  #captured({ epoch, samples, played }: Captured): void {
    this.#watch.block(samples, Date.now());
    if (epoch !== this.#session.epoch) return;
    const { sampleRate, outputLatency } = this.#context!;
    this.#heardSec = Math.max(0, played / sampleRate - this.#shift!.latency - (outputLatency || 0));
    this.#ask({ type: 'samples', epoch, samples, heardSec: this.#heardSec }, [samples.buffer as ArrayBuffer]);
    if (this.#status === 'listening' && played > 0) { this.#set(this.#slow ? 'slow' : 'playing'); this.#clock(); } else if (Date.now() - this.#clockAt >= CLOCK_EVERY_MS) this.#clock();
  }

  fail(): void { this.#failed = true; this.#set('failed'); }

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

  fromPage(m: FromPage): void {
    if (m.type === 'playing') { this.#watch.playing = m.value === true; return; }
    if (m.type === 'transpose') { this.#shift!.semitones = clampSemitones(m.semitones); return; }
    if (m.type === 'title') { this.#ask({ type: 'title', text: m.text, sure: m.sure }); return; }
    if (m.type !== 'media') return;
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
  #set(wanted: Status): void { const status = this.#failed && wanted !== 'blocked' ? 'failed' : wanted; if (status !== this.#status) { this.#status = status; this.#send({ type: 'status', status }); } }

  /** Hands the sound back to the tab at once. */
  end(): void { this.#stream?.getTracks().forEach((t) => t.stop()); void this.#context?.close(); }
}

/** Plays the tab in another key, as soon as it comes. Only there while a song that was read whole is transposed. */
class Transposer {
  #shift: PitchShift | null = null;
  #stop: (() => void) | null = null;
  #ended = false;
  /** Returns how many seconds later than the player it is heard. */
  async start(tabId: number, semitones: number): Promise<number> {
    const context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    this.#stop = () => void context.close();
    const shift = await PitchShift.create(context, new URL('stretch.js', location.href).href), stream = await captureTab(tabId);
    this.#stop = () => { stream.getTracks().forEach((t) => t.stop()); void context.close(); };
    if (this.#ended) { this.#stop(); return 0; }
    context.createMediaStreamSource(stream).connect(shift.input); shift.output.connect(context.destination);
    shift.semitones = semitones; this.#shift = shift;
    await context.resume();
    return shift.latency + (context.outputLatency || context.baseLatency || 0);
  }
  set semitones(n: number) { if (this.#shift) this.#shift.semitones = n; }
  end(): void { this.#ended = true; this.#stop?.(); }
}

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** Any sound file, as the analysis wants it: mono at 22.05 kHz. */
async function decode(file: Uint8Array<ArrayBuffer>): Promise<Float32Array> {
  const sound = await new OfflineAudioContext(1, CQT_SR, CQT_SR).decodeAudioData(file.buffer), left = sound.getChannelData(0), right = sound.numberOfChannels > 1 ? sound.getChannelData(1) : left;
  return left.map((v, i) => (v + right[i]) / 2);
}

/** Serves the panel on one tab: reads its songs whole where the page can hand them over, and follows it live elsewhere. */
class Host {
  readonly #tabId: number;
  readonly #epoch: number;
  readonly #worker = new Worker(new URL('worker.js', location.href), { type: 'module' });
  #page: chrome.runtime.Port | null = null;
  #live: Player | null = null;
  #transposer: Transposer | null = null;
  #clicker: Clicker | null = null;            // here and not in the page, so that clicks are never recorded, delayed or transposed
  #semitones = 0;
  #runs: { key: string; list: Uint8Array[][] } = { key: '', list: [] };
  #ended = false;

  constructor(tabId: number, epoch: number) {
    this.#tabId = tabId; this.#epoch = epoch;
    this.#worker.onmessage = ({ data }: MessageEvent<News | Fault | AboutSong>) => { if (data.type === 'news' || data.type === 'fault') this.#live?.hear(data); else this.#send(data.type === 'share' ? { ...data, share: LOADED + (1 - LOADED) * data.share } : data); };
    this.#worker.onerror = () => { if (this.#live) this.#live.fail(); else this.#send({ type: 'status', status: 'failed' }); };
  }

  attach(port: chrome.runtime.Port): void {
    if (port.sender?.tab?.id !== this.#tabId) return;
    this.#page = port;
    this.#ask({ type: 'remember', on: !port.sender.tab.incognito });
    port.onMessage.addListener((m: FromPage) => this.#fromPage(m));
    port.onDisconnect.addListener(() => { if (this.#page === port) this.end(); });      // closed or navigated away
  }

  #fromPage(m: FromPage): void {
    if (m.type === 'close') this.end();
    else if (m.type === 'live') void this.#goLive();
    else if (m.type === 'find') this.#ask({ type: 'find', key: m.key });
    else if (m.type === 'hush') void chrome.runtime.sendMessage({ to: 'background', type: 'hush', tabId: this.#tabId, on: m.on } satisfies ToBackground);
    else if (m.type === 'clicks') { if (m.on) (this.#clicker ??= new Clicker()).play(m.clicks, m.drop, m.volume); else { this.#clicker?.close(); this.#clicker = null; } }
    else if (m.type === 'piece') void this.#piece(m);
    else if (m.type === 'transpose' && !this.#live) this.#transpose(clampSemitones(m.semitones));
    else { if (m.type === 'transpose') this.#semitones = clampSemitones(m.semitones); this.#live?.fromPage(m); }
  }

  async #piece({ key, title, run, data, last, whole }: FromPage & { type: 'piece' }): Promise<void> {
    if (this.#runs.key !== key) this.#runs = { key, list: [] };
    const { list } = this.#runs;
    (list[run] ??= []).push(fromBase64(data));
    if (!last) return;
    this.#runs = { key: '', list: [] };
    const joined = list.map((r) => { const out = new Uint8Array(r.reduce((a, b) => a + b.length, 0)); let at = 0; for (const b of r) { out.set(b, at); at += b.length; } return out; });
    try { const x = await decode(whole ? joined[0] : assemble(joined)); this.#ask({ type: 'read', key, title, x }, [x.buffer as ArrayBuffer]); }
    catch (e) { if (!(e instanceof UnknownSound || e instanceof DOMException)) console.error('song:', e); this.#send({ type: 'song', key, song: null }); }
  }

  async #goLive(): Promise<void> {
    if (this.#live || this.#ended) return;
    this.#transposer?.end(); this.#transposer = null;
    const live = this.#live = new Player(this.#tabId, this.#epoch, this.#worker, (m) => this.#send(m), () => this.end());
    try { await live.start(await captureTab(this.#tabId)); if (this.#semitones) live.fromPage({ type: 'transpose', semitones: this.#semitones }); }
    catch (e) { console.error('live:', e); this.#send({ type: 'status', status: 'blocked' }); this.end(); }
  }

  #transpose(semitones: number): void {
    this.#semitones = semitones;
    if (!semitones) { this.#transposer?.end(); this.#transposer = null; this.#send({ type: 'late', sec: 0 }); return; }
    if (this.#transposer) { this.#transposer.semitones = semitones; return; }
    const t = this.#transposer = new Transposer();
    t.start(this.#tabId, semitones).then((sec) => { if (this.#transposer === t) { t.semitones = this.#semitones; this.#send({ type: 'late', sec }); } }, (e) => { console.error('transpose:', e); if (this.#transposer === t) { t.end(); this.#transposer = null; this.#send({ type: 'late', sec: 0 }); } });
  }

  #ask(m: ToWorker, transfer: Transferable[] = []): void { this.#worker.postMessage(m, transfer); }
  #send(m: ToPage): void { try { this.#page?.postMessage(m); } catch { /* the page has gone */ } }

  end(): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#live?.end(); this.#transposer?.end(); this.#clicker?.close();
    // give the song maps a moment to be written before this page is closed
    const close = (): void => { clearTimeout(timer); void chrome.runtime.sendMessage({ to: 'background', type: 'ended', tabId: this.#tabId } satisfies ToBackground); }, timer = setTimeout(close, SAVE_LIMIT_MS);
    this.#worker.onmessage = ({ data }: MessageEvent<{ type: string }>) => { if (data.type === 'saved') close(); };
    this.#ask({ type: 'finish' });
  }
}

let host: Host | null = null;
chrome.runtime.onConnect.addListener((port) => { if (port.name === PORT) host?.attach(port); });
chrome.runtime.onMessage.addListener((m: ToOffscreen, _sender, reply: (r: StartReply) => void) => {
  if (m.to !== 'offscreen') return;
  host = new Host(m.tabId, m.epoch);
  reply({ ok: true });
});
