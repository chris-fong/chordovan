import type { BarStrip } from './barStrip.ts';
import type { Measure } from './chartLayout.ts';
import { ChartView } from './chartView.ts';
import { el } from './draw.ts';
import { NowView } from './nowView.ts';
import chordCss from './chord.css?inline';
import controlsCss from './controls.css?inline';
import css from './panel.css?inline';
import { Drag, type Place } from './panelDrag.ts';
import { DEFAULTS, type Settings } from './settings.ts';
import { SettingsCard } from './settingsCard.ts';
import { SteadyText } from './steadyText.ts';
import type { ChordView, Moment } from './timeline.ts';
import type { Status } from './messages.ts';

export type View = 'now' | 'chart';
export interface PanelState { /** The moment being heard, in seconds, and every chord known. */ sec: number; chords: ChordView[]; moment: Moment; strip: BarStrip | null; /** Where the metronome's pendulum hangs, -1 to 1. */ swing?: number | null; measures: () => Measure<ChordView>[]; key: string; bpm: number | null; dotted: boolean; meter: string; /** Known from the whole song, so labels change at once, on the beat. */ certain?: boolean }
export interface PanelHandlers { close(): void; transpose(semitones: number): void; settings(s: Settings, still: boolean): void; /** The user chose a chord or a beat. */ seek(sec: number): void; view(v: View): void; moved(p: Place): void }

const CARD_PX = 250, SWING_DEG = 24, ENTER_MS = 200, EXIT_MS = 150, LASTS_MS = 1000;
const LABELS: Partial<Record<Status, string>> = { listening: 'Listening ahead...', reading: 'Analyzing...', advert: 'Waiting for the advert to end', idle: 'Waiting for a song', paused: 'Paused', counting: 'Counting in...', slow: 'Falling behind' };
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
  readonly #metronome = el('button', 'metronome');
  readonly #gear = el('button', 'gear');
  readonly #card: SettingsCard;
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

  constructor(on: PanelHandlers, { view = 'now' as View, waitSec = 4, version = '', settings = DEFAULTS } = {}) {
    this.#on = on; this.#card = new SettingsCard(settings, (s, still) => this.#apply(s, still)); this.#view = view; this.#waitSec = waitSec;
    const top = el('div', 'top'), info = el('span', 'info'), tools = el('span', 'tools'), foot = el('div', 'foot'), stepper = el('span', 'transpose'), views = el('span', 'view'), close = el('button', 'close');
    this.#box.setAttribute('aria-label', 'Chords');
    stepper.setAttribute('role', 'group'); stepper.setAttribute('aria-label', 'Transpose'); stepper.append(this.#less, this.#amount, this.#more);
    this.#less.setAttribute('aria-label', 'Down a semitone'); this.#more.setAttribute('aria-label', 'Up a semitone');
    this.#less.addEventListener('click', () => this.#shift(this.#semitones - 1)); this.#more.addEventListener('click', () => this.#shift(this.#semitones + 1)); this.#amount.addEventListener('click', () => this.#shift(0));
    views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'View'); views.append(this.#views.now, this.#views.chart);
    for (const v of ['now', 'chart'] as const) this.#views[v].addEventListener('click', () => this.#look(v));
    close.setAttribute('aria-label', 'Turn off chords'); close.title = version ? `Turn off chords (version ${version})` : 'Turn off chords'; close.addEventListener('click', () => on.close());
    close.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9"/></svg>';
    this.#metronome.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6.5L3.75 15.75h10.5L12 6.5"/><path class="needle" d="M9 13V2"/></svg>';
    this.#metronome.append(this.#info.bpm); this.#metronome.addEventListener('click', () => { this.#card.settings = { ...this.#card.settings, metronome: !this.#card.settings.metronome }; this.#apply(this.#card.settings, true); });
    this.#gear.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="9" cy="9" r="5" stroke-width="1.5"/><circle cx="9" cy="9" r="6.6" stroke-width="2.2" stroke-dasharray="2.3 2.884" stroke-dashoffset="1.15"/><circle cx="9" cy="9" r="1.9" stroke-width="1.5"/></svg>';
    this.#gear.setAttribute('aria-label', 'Settings'); this.#gear.title = 'Settings'; this.#gear.addEventListener('click', (e) => this.#open(!this.#card.root.classList.contains('open'), e.detail === 0));
    info.append(this.#info.key, stepper, this.#metronome, this.#info.meter); tools.append(views, this.#gear, close); top.append(info, tools);
    this.#status.setAttribute('role', 'status'); this.#wait.append(this.#fill); foot.append(this.#now.bar, this.#wait, this.#status);
    // a click must not leave a button holding the keyboard: the space bar belongs to the player
    this.#box.addEventListener('mousedown', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); });
    this.#box.append(top, this.#now.row, this.#chart.root, foot, this.#card.root);
    const style = el('style'); style.textContent = chordCss + controlsCss + css;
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
    // the entrance is for opening the panel, not for moving it into and out of full screen
    setTimeout(() => this.#box.classList.add('settled'), ENTER_MS);
    doc.addEventListener('fullscreenchange', this.#rise);
    doc.addEventListener('pointerdown', this.#outside, true); doc.addEventListener('keydown', this.#escape, true);
    this.#drag = new Drag(this.#box, place, (p) => this.#on.moved(p), (e) => this.#choose(e));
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
    const doc = this.#host.ownerDocument;
    doc.removeEventListener('fullscreenchange', this.#rise); doc.removeEventListener('pointerdown', this.#outside, true); doc.removeEventListener('keydown', this.#escape, true);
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
    const paused = this.#state === 'paused';
    if (chart) this.#chart.show(measures, s.sec, paused);
    else { this.#now.chords(s.chords, s.moment.current?.id ?? null, paused); this.#now.strip(s.strip, this.#still.matches); }
    const wants = this.#view === 'chart' && !chart && this.#state === 'playing' ? 'No steady beat' : (LABELS[this.#state] ?? '');
    if (this.#status.textContent !== wants) this.#status.textContent = wants;
    if (this.#card.settings.metronome && !this.#still.matches) this.#hang(s.swing ?? 0);
    const now = performance.now(), steady = (t: SteadyText, v: string): string => (s.certain ? t.set(v) : t.take(v, now));
    this.#text(this.#info.key, steady(this.#steady.key, s.key)); this.#text(this.#info.meter, steady(this.#steady.meter, s.meter));
    this.#text(this.#info.bpm, steady(this.#steady.bpm, s.bpm === null ? '' : `\u2669${s.dotted ? '.' : ''} ${Math.round(s.bpm)}`));
  }

  #text(e: HTMLElement, t: string): void { if (e.textContent !== t) e.textContent = t; }

  /** The whole song is known and its player can be sent anywhere: chords can be chosen, and songs counted in. */
  set whole(on: boolean) { this.#card.countable = on; this.#box.classList.toggle('whole', on); }
  /** A chord on the ribbon, or a chord or beat in the chart. */
  #choose(e: Element): void {
    const sec = this.#box.classList.contains('whole') ? e.closest<HTMLElement>('[data-sec]')?.dataset.sec : undefined;
    if (sec === undefined) return;
    this.#now.follow(); this.#chart.follow(); this.#on.seek(+sec);
  }
  readonly #outside = (e: Event): void => { if (!e.composedPath().includes(this.#host)) this.#open(false); };
  readonly #escape = (e: KeyboardEvent): void => { if (e.key === 'Escape') this.#open(false, true); };
  #open(on: boolean, atOnce = false): void {
    const r = this.#box.getBoundingClientRect(), room = r.bottom + CARD_PX <= innerHeight;
    this.#card.open(on, !room && r.top > innerHeight - r.bottom, atOnce); this.#gear.setAttribute('aria-expanded', String(on));
  }
  #apply(s: Settings, still: boolean): void { this.#mark(); if (!s.metronome) this.#hang(0); this.#on.settings(s, still); }
  /** Set on the needle itself, every frame, from the place in the song: no easing, or it would lag the beat. */
  #hang(swing: number): void { this.#metronome.querySelector<SVGElement>('.needle')!.style.transform = `rotate(${(swing * SWING_DEG).toFixed(1)}deg)`; }

  #look(v: View): void { this.#view = v; this.#mark(); this.#on.view(v); }
  #shift(n: number): void { const to = Math.max(-12, Math.min(12, n)); if (to === this.#semitones) return; this.#semitones = to; this.#steady.key.clear(); this.#mark(); this.#on.transpose(to); }

  #mark(): void {
    this.#box.dataset.view = this.#view;
    for (const v of ['now', 'chart'] as const) this.#views[v].setAttribute('aria-pressed', String(v === this.#view));
    const ticking = this.#card.settings.metronome;
    this.#metronome.setAttribute('aria-pressed', String(ticking)); this.#metronome.setAttribute('aria-label', 'Metronome'); this.#metronome.title = ticking ? 'Metronome off' : 'Metronome on';
    const n = this.#semitones;
    this.#amount.textContent = n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0';
    this.#amount.classList.toggle('on', n !== 0);
    this.#amount.setAttribute('aria-label', n ? `Transposed ${n} semitones. Back to 0` : 'Not transposed');
    this.#less.disabled = n <= -12; this.#more.disabled = n >= 12;
  }
}
