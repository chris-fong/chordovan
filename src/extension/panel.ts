import type { BarStrip } from './barStrip.ts';
import type { Measure } from './chartLayout.ts';
import { ChartView } from './chartView.ts';
import { el } from './draw.ts';
import { NowView } from './nowView.ts';
import css from './panel.css?inline';
import { Drag, type Place } from './panelDrag.ts';
import { SteadyText } from './steadyText.ts';
import type { ChordView, Moment } from './timeline.ts';
import type { Status } from './messages.ts';

export type View = 'now' | 'chart';
export interface PanelState { moment: Moment; strip: BarStrip | null; measures: () => Measure<ChordView>[]; key: string; bpm: number | null; dotted: boolean; meter: string; /** Known from the whole song, so labels change at once, on the beat. */ certain?: boolean }
export interface PanelHandlers { close(): void; transpose(semitones: number): void; view(v: View): void; moved(p: Place): void }

const EXIT_MS = 150, LASTS_MS = 1000;
const LABELS: Partial<Record<Status, string>> = { listening: 'Listening ahead...', reading: 'Analyzing...', advert: 'Waiting for the advert to end', idle: 'Waiting for a song', paused: 'Paused', slow: 'Falling behind' };
/** States without chords to show. */
const EMPTY: readonly Status[] = ['listening', 'reading', 'advert', 'idle', 'blocked', 'failed', 'refresh', 'off'], MESSAGES: readonly Status[] = ['blocked', 'failed', 'refresh'];

/** The panel on the page. Draws what it is told; knows nothing of sound or time. */
export class Panel {
  readonly #host = el('div');
  readonly #root = this.#host.attachShadow({ mode: 'open' });
  readonly #box = el('section', 'panel');
  readonly #now = new NowView();
  readonly #chart = new ChartView();
  readonly #info = { key: el('span', 'key'), bpm: el('span', 'bpm'), meter: el('span', 'meter') };
  readonly #steady = { key: new SteadyText(LASTS_MS), bpm: new SteadyText(LASTS_MS), meter: new SteadyText(LASTS_MS) };
  readonly #amount = el('button', 'amount');
  readonly #less = el('button', 'step', '\u2212');
  readonly #more = el('button', 'step', '+');
  readonly #views = { now: el('button', '', 'Now'), chart: el('button', '', 'Chart') };
  readonly #status = el('span', 'status');
  readonly #wait = el('div', 'wait');
  readonly #fill = el('i');
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)');
  readonly #on: PanelHandlers;
  readonly #waitSec: number;
  #drag: Drag | null = null;
  #view: View;
  #semitones = 0;
  #state: Status = 'off';

  constructor(on: PanelHandlers, { view = 'now' as View, waitSec = 4, version = '' } = {}) {
    this.#on = on; this.#view = view; this.#waitSec = waitSec;
    const top = el('div', 'top'), info = el('span', 'info'), tools = el('span', 'tools'), foot = el('div', 'foot'), stepper = el('span', 'transpose'), views = el('span', 'view'), close = el('button', 'close');
    this.#box.setAttribute('aria-label', 'Chords');
    stepper.setAttribute('role', 'group'); stepper.setAttribute('aria-label', 'Transpose'); stepper.append(this.#less, this.#amount, this.#more);
    this.#less.setAttribute('aria-label', 'Down a semitone'); this.#more.setAttribute('aria-label', 'Up a semitone');
    this.#less.addEventListener('click', () => this.#shift(this.#semitones - 1)); this.#more.addEventListener('click', () => this.#shift(this.#semitones + 1)); this.#amount.addEventListener('click', () => this.#shift(0));
    views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'View'); views.append(this.#views.now, this.#views.chart);
    for (const v of ['now', 'chart'] as const) this.#views[v].addEventListener('click', () => this.#choose(v));
    close.setAttribute('aria-label', 'Turn off chords'); close.title = version ? `Turn off chords (version ${version})` : 'Turn off chords'; close.addEventListener('click', () => on.close());
    close.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9"/></svg>';
    info.append(this.#info.key, stepper, this.#info.bpm, this.#info.meter); tools.append(views, close); top.append(info, tools);
    this.#status.setAttribute('role', 'status'); this.#wait.append(this.#fill); foot.append(this.#now.bar, this.#wait, this.#status);
    // a click must not leave a button holding the keyboard: the space bar belongs to the player
    this.#box.addEventListener('mousedown', (e) => e.preventDefault());
    this.#box.append(top, this.#now.row, this.#chart.root, foot);
    const style = el('style'); style.textContent = css;
    this.#root.append(style, this.#box);
    this.#mark();
  }

  mount(doc: Document, place: Place | null = null): void {
    this.#host.popover = 'manual';
    // `all` first, and everything marked important: the page's own rules must not reach the host
    const own = { all: 'initial', position: 'fixed', inset: '0', width: '0', height: '0', margin: '0', padding: '0', border: '0', overflow: 'visible', background: 'none', display: 'block', opacity: '1', visibility: 'visible' };
    for (const [name, value] of Object.entries(own)) this.#host.style.setProperty(name, value, 'important');
    doc.documentElement.append(this.#host);
    this.#rise();
    doc.addEventListener('fullscreenchange', this.#rise);
    this.#drag = new Drag(this.#box, place, (p) => this.#on.moved(p));
  }

  /**
   * Puts the panel above everything. In full screen the browser ignores clicks outside the full-screen element, so the
   * panel moves inside it; a bare video cannot hold it, and there it can only be seen.
   */
  readonly #rise = (): void => {
    const doc = this.#host.ownerDocument, full = doc.fullscreenElement, home = full && !full.matches('video, iframe, img, canvas') ? full : doc.documentElement;
    try {
      if (this.#host.matches(':popover-open')) this.#host.hidePopover();
      if (this.#host.parentNode !== home) home.append(this.#host);
      this.#host.showPopover();
    } catch { /* already gone */ }
  };

  unmount(): void {
    this.#drag?.end();
    this.#host.ownerDocument.removeEventListener('fullscreenchange', this.#rise);
    this.#box.classList.add('closed');
    setTimeout(() => this.#host.remove(), EXIT_MS);
  }

  setStatus(status: Status, site: string): void {
    if (status === this.#state) return;
    const before = this.#state;
    this.#state = status;
    this.#box.dataset.status = status;
    this.#status.textContent = LABELS[status] ?? '';
    for (const a of this.#wait.getAnimations({ subtree: true })) a.cancel();
    if (status === 'listening' || status === 'reading' || status === 'idle') {
      this.#now.clear();
      for (const i of Object.values(this.#info)) i.textContent = '';
      for (const t of Object.values(this.#steady)) t.clear();
      if (status === 'listening') this.#fill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: this.#waitSec * 1000, fill: 'forwards' });     // the wait really is this long
      this.#fill.style.transform = 'scaleX(0)';
    }
    if (status === 'blocked') this.#now.message(`Can't capture audio from ${site}. Normal playback restored.`);
    else if (status === 'failed') this.#now.message('Couldn\'t read the chords. The sound carries on.');
    else if (status === 'refresh') this.#now.message('Refresh this page once, then turn chords on again.');
    else if (MESSAGES.includes(before)) this.#now.clear();
    this.#mark();
  }

  /** How much of the song has been read, 0 to 1. */
  progress(share: number): void { this.#fill.style.transform = `scaleX(${share.toFixed(3)})`; }

  draw(s: PanelState): void {
    if (EMPTY.includes(this.#state)) return;
    const measures = this.#view === 'chart' ? s.measures() : [], chart = measures.length > 0;
    this.#box.dataset.show = chart ? 'chart' : 'now';
    if (chart) this.#chart.show(measures);
    else { this.#now.chords(s.moment); this.#now.strip(s.strip, this.#still.matches); }
    const wants = this.#view === 'chart' && !chart && this.#state === 'playing' ? 'No steady beat' : (LABELS[this.#state] ?? '');
    if (this.#status.textContent !== wants) this.#status.textContent = wants;
    const now = performance.now(), steady = (t: SteadyText, v: string): string => (s.certain ? t.set(v) : t.take(v, now));
    this.#text(this.#info.key, steady(this.#steady.key, s.key)); this.#text(this.#info.meter, steady(this.#steady.meter, s.meter));
    this.#text(this.#info.bpm, steady(this.#steady.bpm, s.bpm === null ? '' : `\u2669${s.dotted ? '.' : ''} ${Math.round(s.bpm)}`));
  }

  #text(e: HTMLElement, t: string): void { if (e.textContent !== t) e.textContent = t; }

  #choose(v: View): void { this.#view = v; this.#mark(); this.#on.view(v); }
  #shift(n: number): void { const to = Math.max(-12, Math.min(12, n)); if (to === this.#semitones) return; this.#semitones = to; this.#steady.key.clear(); this.#mark(); this.#on.transpose(to); }

  #mark(): void {
    this.#box.dataset.view = this.#view;
    for (const v of ['now', 'chart'] as const) this.#views[v].setAttribute('aria-pressed', String(v === this.#view));
    const n = this.#semitones;
    this.#amount.textContent = n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0';
    this.#amount.classList.toggle('on', n !== 0);
    this.#amount.setAttribute('aria-label', n ? `Transposed ${n} semitones. Back to 0` : 'Not transposed');
    this.#less.disabled = n <= -12; this.#more.disabled = n >= 12;
  }
}
