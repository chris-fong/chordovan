import { el } from './draw.ts';
import { MOST_BEATS, type Settings } from './settings.ts';

/** The card under the gear. Every change takes effect at once, on the chords in view beside it. */
export class SettingsCard {
  readonly root = el('div', 'settings');
  readonly #changed: (s: Settings, still: boolean) => void;
  readonly #switches = new Map<'metronome' | 'detailed' | 'numbers', HTMLButtonElement>();
  readonly #volume = el('input', 'volume');
  readonly #beats = el('span', 'beats');
  readonly #less = el('button', 'step', '\u2212');
  readonly #more = el('button', 'step', '+');
  readonly #count = el('div', 'setting');
  #settings: Settings;

  /** `changed` hears every new setting; `still` is false while a slider is being dragged. */
  constructor(settings: Settings, changed: (s: Settings, still: boolean) => void) {
    this.#settings = settings; this.#changed = changed;
    this.root.setAttribute('role', 'group'); this.root.setAttribute('aria-label', 'Settings'); this.root.inert = true;
    const volume = el('label', 'setting'), stepper = el('span', 'transpose');
    Object.assign(this.#volume, { type: 'range', min: '0', max: '100' }); volume.append(el('span', '', 'Volume'), this.#volume);
    this.#volume.addEventListener('input', () => this.#set({ volume: +this.#volume.value / 100 }, false)); this.#volume.addEventListener('change', () => { this.#set({ volume: +this.#volume.value / 100 }, true); this.#volume.blur(); });
    stepper.setAttribute('role', 'group'); stepper.setAttribute('aria-label', 'Beats counted in'); stepper.append(this.#less, this.#beats, this.#more); this.#beats.setAttribute('role', 'status');
    this.#less.setAttribute('aria-label', 'Fewer beats'); this.#more.setAttribute('aria-label', 'More beats');
    this.#less.addEventListener('click', () => this.#set({ countIn: this.#settings.countIn - 1 })); this.#more.addEventListener('click', () => this.#set({ countIn: this.#settings.countIn + 1 }));
    this.#count.append(el('span', '', 'Count-in'), stepper);
    this.root.append(this.#switch('metronome', 'Metronome'), volume, this.#count, el('hr'), this.#switch('detailed', 'Detailed chords', 'Dmaj\u2079, not D'), this.#switch('numbers', 'Number notation', '1 4 5, not A D E'));
    this.#show();
  }

  get settings(): Settings { return this.#settings; }
  set settings(s: Settings) { this.#settings = s; this.#show(); }
  /** A count-in needs a player that can be started on the beat. */
  set countable(on: boolean) { this.#count.classList.toggle('off', !on); this.#count.title = on ? '' : 'Only for songs that were analyzed before playing'; this.#less.disabled = !on || this.#settings.countIn <= 0; this.#more.disabled = !on || this.#settings.countIn >= MOST_BEATS; }

  /** Opens towards the side with room. From the keyboard it is there, or gone, at once. */
  open(on: boolean, above: boolean, atOnce: boolean): void { this.root.classList.toggle('at-once', atOnce); if (on) this.root.classList.toggle('above', above); this.root.classList.toggle('open', on); this.root.inert = !on; }

  #switch(key: 'metronome' | 'detailed' | 'numbers', name: string, hint = ''): HTMLButtonElement {
    const row = el('button', 'setting'), text = el('span', '', name); if (hint) text.append(el('small', '', hint));
    row.setAttribute('role', 'switch'); row.append(text, el('span', 'switch')); row.addEventListener('click', () => this.#set({ [key]: !this.#settings[key] }));
    this.#switches.set(key, row); return row;
  }
  #set(part: Partial<Settings>, still = true): void { this.#settings = { ...this.#settings, ...part }; this.#show(); this.#changed(this.#settings, still); }
  #show(): void {
    const s = this.#settings, off = this.#count.classList.contains('off');
    for (const [k, row] of this.#switches) row.setAttribute('aria-checked', String(s[k]));
    const v = String(Math.round(s.volume * 100)); if (this.#volume.value !== v) this.#volume.value = v; this.#volume.style.setProperty('--at', `${v}%`);
    this.#beats.textContent = s.countIn ? `${s.countIn} beat${s.countIn > 1 ? 's' : ''}` : 'Off'; this.#beats.classList.toggle('on', s.countIn > 0);
    this.#less.disabled = off || s.countIn <= 0; this.#more.disabled = off || s.countIn >= MOST_BEATS;
  }
}
