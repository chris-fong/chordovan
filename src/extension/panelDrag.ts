const MARGIN = 16, RESPONSE_S = 0.4, FLICK = 400, MEMORY_MS = 80, FRESH_MS = 60, GLIDE = 0.99, TAP_PX = 4;
export interface Place { x: number; y: number }

/**
 * Moves a fixed-position element with the pointer: exactly while held, then on with its speed into a spring that can be
 * caught again at any moment. It always comes to rest inside the window. A press that hardly moves is a tap on what lies
 * under it. Lists inside keep a finger's movements to themselves.
 */
export class Drag {
  readonly #box: HTMLElement;
  readonly #rested: (p: Place) => void;
  readonly #tapped: (e: Element) => void;
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)');
  readonly #stop = new AbortController();
  #at: Place;
  #speed: Place = { x: 0, y: 0 };
  #frame = 0;
  #held: { id: number; dx: number; dy: number; from: Place; on: Element | null; log: [number, number, number][] } | null = null;

  constructor(box: HTMLElement, start: Place | null, rested: (p: Place) => void, tapped: (e: Element) => void = () => {}) {
    this.#box = box; this.#rested = rested; this.#tapped = tapped;
    this.#at = this.#inside(start ?? { x: Infinity, y: MARGIN });
    this.#draw();
    const signal = this.#stop.signal;
    box.addEventListener('pointerdown', (e) => this.#down(e), { signal });
    box.addEventListener('pointermove', (e) => this.#move(e), { signal });
    for (const n of ['pointerup', 'pointercancel'] as const) box.addEventListener(n, (e) => this.#up(e), { signal });
    // a finger in a list scrolls it, and a click without a pointer comes from the keyboard
    box.addEventListener('click', (e) => { const touch = (e as PointerEvent).pointerType === 'touch'; if (touch || e.detail === 0) this.#tapped(e.composedPath()[0] as Element); }, { signal });
    addEventListener('resize', () => { if (!this.#held) this.#settle(this.#inside(this.#at), false); }, { signal });
  }

  end(): void { this.#stop.abort(); cancelAnimationFrame(this.#frame); }

  #limit(axis: 'x' | 'y'): number { return Math.max(MARGIN, (axis === 'x' ? innerWidth - this.#box.offsetWidth : innerHeight - this.#box.offsetHeight) - MARGIN); }
  #inside(p: Place): Place { return { x: Math.min(this.#limit('x'), Math.max(MARGIN, p.x)), y: Math.min(this.#limit('y'), Math.max(MARGIN, p.y)) }; }
  #draw(): void { this.#box.style.translate = `${this.#at.x}px ${this.#at.y}px`; }

  #down(e: PointerEvent): void {
    const on = e.composedPath()[0] as Element;
    if (this.#held || e.button !== 0 || on.closest?.('button, .settings') || (e.pointerType === 'touch' && on.closest?.('.scrolls'))) return;
    const caught = this.#frame !== 0;                                 // stopping a moving panel is no tap
    cancelAnimationFrame(this.#frame); this.#frame = 0;
    this.#box.setPointerCapture(e.pointerId); this.#box.classList.add('dragging');
    this.#held = { id: e.pointerId, dx: e.clientX - this.#at.x, dy: e.clientY - this.#at.y, from: { x: e.clientX, y: e.clientY }, on: caught ? null : on, log: [[e.timeStamp, e.clientX, e.clientY]] };
  }

  #move(e: PointerEvent): void {
    const h = this.#held;
    if (h?.id !== e.pointerId) return;
    const want = { x: e.clientX - h.dx, y: e.clientY - h.dy }, edge = this.#inside(want);
    const soft = (over: number, size: number) => (over * size * 0.55) / (size + 0.55 * Math.abs(over));      // resists past the edge
    this.#at = { x: edge.x + soft(want.x - edge.x, this.#box.offsetWidth), y: edge.y + soft(want.y - edge.y, this.#box.offsetHeight) };
    this.#draw();
    h.log.push([e.timeStamp, e.clientX, e.clientY]);
    while (h.log.length > 2 && e.timeStamp - h.log[0][0] > MEMORY_MS) h.log.shift();
  }

  #up(e: PointerEvent): void {
    const h = this.#held;
    if (h?.id !== e.pointerId) return;
    this.#held = null; this.#box.classList.remove('dragging');
    if (h.on && e.type === 'pointerup' && Math.hypot(e.clientX - h.from.x, e.clientY - h.from.y) < TAP_PX && !h.log.some(([, x, y]) => Math.hypot(x - h.from.x, y - h.from.y) >= TAP_PX)) this.#tapped(h.on);
    const a = h.log[0], b = h.log.at(-1)!, dt = (b[0] - a[0]) / 1000, moving = e.timeStamp - b[0] < FRESH_MS && dt > 0;
    this.#speed = moving ? { x: (b[1] - a[1]) / dt, y: (b[2] - a[2]) / dt } : { x: 0, y: 0 };
    const glide = (v: number) => (v / 1000) * (GLIDE / (1 - GLIDE));
    this.#settle(this.#inside({ x: this.#at.x + glide(this.#speed.x), y: this.#at.y + glide(this.#speed.y) }), Math.hypot(this.#speed.x, this.#speed.y) > FLICK);
  }

  #settle(to: Place, flicked: boolean): void {
    cancelAnimationFrame(this.#frame);
    const rest = () => { this.#frame = 0; this.#at = to; this.#speed = { x: 0, y: 0 }; this.#draw(); this.#rested(to); };
    if (this.#still.matches) { rest(); return; }
    const w = (2 * Math.PI) / RESPONSE_S, z = flicked ? 0.8 : 1;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000) / 4;
      last = now;
      for (let n = 0; n < 4; n++) for (const k of ['x', 'y'] as const) { this.#speed[k] += (w * w * (to[k] - this.#at[k]) - 2 * z * w * this.#speed[k]) * dt; this.#at[k] += this.#speed[k] * dt; }
      if ((['x', 'y'] as const).every((k) => Math.abs(to[k] - this.#at[k]) < 0.3 && Math.abs(this.#speed[k]) < 5)) { rest(); return; }
      this.#draw();
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }
}
