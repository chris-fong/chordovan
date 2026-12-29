import type { BeatInBar } from '../analysis/rhythm.ts';
import { el } from '../extension/draw.ts';
import type { ChordView } from '../extension/timeline.ts';
import type { Spectrum } from './spectrum.ts';

export interface Loop { from: number; to: number }
export interface TimelineHandlers { seek(sec: number, more: boolean): void; loop(l: Loop): void }
const STEP_S = 5, LOW: [number, number, number] = [61, 18, 31], MIDDLE: [number, number, number] = [190, 92, 74], HIGH: [number, number, number] = [240, 200, 120];
export const clock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** The whole song at a glance: its sound as an FFT over time, painted while it is read, the place being heard, and the loop. */
export class TimelineView {
  readonly root = el('div', 'timeline');
  readonly #canvas = el('canvas', 'picture');
  readonly #cover = el('div', 'cover');
  readonly #bars = el('canvas', 'bars');
  readonly #head = el('div', 'head');
  readonly #hint = el('div', 'hint');
  readonly #loop = el('div', 'loop');
  readonly #ends = { from: el('button', 'end from'), to: el('button', 'end to') };
  readonly #on: TimelineHandlers;
  #length = 1;
  #width = 1;
  #chords: ChordView[] = [];
  #downbeats: number[] = [];
  #looped: Loop | null = null;
  #held: number | null = null;

  constructor(on: TimelineHandlers) {
    this.#on = on;
    this.root.tabIndex = 0; this.root.setAttribute('role', 'slider'); this.root.setAttribute('aria-label', 'Place in the song');
    this.#ends.from.setAttribute('aria-label', 'Loop starts'); this.#ends.to.setAttribute('aria-label', 'Loop ends');
    this.#loop.append(this.#ends.from, this.#ends.to); this.#loop.hidden = true;
    this.root.append(this.#canvas, this.#bars, this.#cover, this.#loop, this.#head, this.#hint);
    new ResizeObserver(() => { this.#width = this.root.clientWidth || 1; this.#rule(); this.loop = this.#looped; }).observe(this.root);
    this.root.addEventListener('pointerdown', (e) => { if (this.#held !== null || e.button !== 0) return; this.#held = e.pointerId; this.root.setPointerCapture(e.pointerId); this.#on.seek(this.#secAt(e.clientX), true); });
    this.root.addEventListener('pointermove', (e) => { this.#point(e); if (this.#held === e.pointerId) this.#on.seek(this.#secAt(e.clientX), true); });
    for (const n of ['pointerup', 'pointercancel'] as const) this.root.addEventListener(n, (e) => { if (this.#held !== e.pointerId) return; this.#held = null; this.#on.seek(this.#secAt(e.clientX), false); });
    this.root.addEventListener('pointerleave', () => this.#hint.classList.remove('on'));
    this.root.addEventListener('keydown', (e) => { const by = { ArrowLeft: -STEP_S, ArrowRight: STEP_S }[e.key]; if (by === undefined || e.target !== this.root) return; e.preventDefault(); e.stopPropagation(); this.#on.seek(Math.max(0, Math.min(this.#length, +this.root.ariaValueNow! + by)), false); });
    for (const which of ['from', 'to'] as const) this.#drag(which);
  }

  #secAt(x: number): number { const r = this.root.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * this.#length; }

  /** A new song; its picture and chords come later. */
  start(length: number): void {
    this.#length = Math.max(0.1, length); this.#chords = []; this.#downbeats = []; this.loop = null; this.root.classList.remove('read');
    this.root.setAttribute('aria-valuemin', '0'); this.root.setAttribute('aria-valuemax', String(Math.round(length)));
    this.#canvas.width = 0; this.#rule(); this.share(0);
  }
  /** How much has been read. The cover only ever draws back. */
  share(n: number): void { this.#cover.style.transform = `scaleX(${(1 - n).toFixed(4)})`; }
  /** The chords are known. */
  song(chords: ChordView[], beats: BeatInBar[]): void { this.#chords = chords; this.#downbeats = beats.filter((b) => b.at === 0).map((b) => b.t); this.root.classList.add('read'); this.share(1); this.#rule(); }

  picture(s: Spectrum): void {
    const c = this.#canvas, g = c.getContext('2d')!; c.width = s.columns; c.height = s.rows;
    const image = g.createImageData(s.columns, s.rows);
    for (let x = 0; x < s.columns; x++) for (let r = 0; r < s.rows; r++) {
      const v = s.level[x * s.rows + r] ** 1.5, at = 4 * ((s.rows - 1 - r) * s.columns + x), [a, b, t] = v < 0.5 ? [LOW, MIDDLE, 2 * v] : [MIDDLE, HIGH, 2 * v - 1];
      for (let k = 0; k < 3; k++) image.data[at + k] = a[k] + (b[k] - a[k]) * t;
      image.data[at + 3] = Math.min(255, 640 * v);
    }
    g.putImageData(image, 0, 0);
  }

  /** Marks the bars, or every fourth where they would crowd. */
  #rule(): void {
    const c = this.#bars, scale = devicePixelRatio || 1, w = this.#width, h = this.root.clientHeight; c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    if (!this.#downbeats.length) return;
    const g = c.getContext('2d')!, every = [1, 2, 4, 8, 16].find((n) => (w * n) / this.#downbeats.length > 7) ?? 32;
    g.scale(scale, scale); g.fillStyle = 'rgb(245 236 220 / .5)';
    this.#downbeats.forEach((t, i) => { if (i % every === 0) g.fillRect(Math.round((t / this.#length) * w), h - (i % (4 * every) === 0 ? 9 : 5), 1, 9); });
  }

  /** The place being heard, set anew every frame. */
  at(sec: number): void {
    this.#head.style.transform = `translateX(${((sec / this.#length) * this.#width).toFixed(1)}px)`;
    const s = String(Math.round(sec)); if (this.root.ariaValueNow !== s) { this.root.ariaValueNow = s; this.root.ariaValueText = clock(sec); }
  }

  #point(e: PointerEvent): void {
    if (e.pointerType === 'touch' && this.#held === null) return;
    const sec = this.#secAt(e.clientX), chord = this.#chords.findLast((c) => c.startSec <= sec)?.name, text = chord ? `${clock(sec)}  ${chord}` : clock(sec);
    if (this.#hint.textContent !== text) this.#hint.textContent = text;
    this.#hint.classList.add('on');
    const half = this.#hint.offsetWidth / 2, x = e.clientX - this.root.getBoundingClientRect().left; this.#hint.style.transform = `translateX(${Math.round(Math.max(0, Math.min(this.#width - 2 * half, x - half)))}px)`;
  }

  set loop(l: Loop | null) { this.#looped = l; this.#loop.hidden = !l; if (l) this.#place(l); }
  #place({ from, to }: Loop): void {
    const x = (s: number): number => (s / this.#length) * this.#width;
    this.#loop.style.width = `${x(to) - x(from)}px`; this.#loop.style.transform = `translateX(${x(from)}px)`;
    for (const [k, v] of [['from', from], ['to', to]] as const) { this.#ends[k].title = clock(v); }
  }
  /** The nearest bar line to a moment that leaves at least one bar in the loop. */
  #snap(which: 'from' | 'to', sec: number): Loop {
    const l = this.#looped!, lines = [...this.#downbeats, this.#length].filter((t) => (which === 'from' ? t < l.to - 0.2 : t > l.from + 0.2)), t = lines.reduce((a, b) => (Math.abs(b - sec) < Math.abs(a - sec) ? b : a), l[which]);
    return { ...l, [which]: t };
  }

  /** An end follows the pointer exactly, and rests on a bar line. */
  #drag(which: 'from' | 'to'): void {
    const b = this.#ends[which]; let id: number | null = null, off = 0;
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (id !== null || e.button !== 0 || !this.#looped) return; id = e.pointerId; b.setPointerCapture(id); off = e.clientX - this.root.getBoundingClientRect().left - (this.#looped[which] / this.#length) * this.#width; });
    b.addEventListener('pointermove', (e) => { e.stopPropagation(); if (id !== e.pointerId || !this.#looped) return; const s = this.#secAt(e.clientX - off), l = this.#looped; this.#place(which === 'from' ? { from: Math.min(s, l.to - 0.2), to: l.to } : { from: l.from, to: Math.max(s, l.from + 0.2) }); });
    const up = (e: PointerEvent): void => { e.stopPropagation(); if (id !== e.pointerId) return; id = null; if (this.#looped) this.#on.loop(this.#snap(which, this.#secAt(e.clientX - off))); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('keydown', (e) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!way || !this.#looped) return;
      e.preventDefault(); e.stopPropagation();
      const now = this.#looped[which], next = way > 0 ? this.#downbeats.find((t) => t > now + 0.05) ?? this.#length : this.#downbeats.findLast((t) => t < now - 0.05); if (next !== undefined) this.#on.loop(this.#snap(which, next));
    });
  }
}
