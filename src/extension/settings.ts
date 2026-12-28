/** What the user can switch. Kept in the browser, for every page. */
export interface Settings {
  metronome: boolean;
  /** 0 to 1. */
  volume: number;
  /** Beats counted before the song plays; 0 is off. */
  countIn: number;
  /** Dmaj9 rather than D. */
  detailed: boolean;
  /** 1 4 5 rather than A D E. */
  numbers: boolean;
}
export const MOST_BEATS = 16;
export const DEFAULTS: Settings = { metronome: false, volume: 0.6, countIn: 0, detailed: false, numbers: false };

/** Settings from the browser's storage; anything missing or odd becomes the default. */
export function readSettings(saved: unknown): Settings {
  const s = (typeof saved === 'object' && saved ? saved : {}) as Partial<Record<keyof Settings, unknown>>, flag = (k: 'metronome' | 'detailed' | 'numbers'): boolean => (typeof s[k] === 'boolean' ? s[k] : DEFAULTS[k]);
  const within = (v: unknown, most: number, usual: number): number => (typeof v === 'number' && v >= 0 && v <= most ? v : usual);
  return { metronome: flag('metronome'), volume: within(s.volume, 1, DEFAULTS.volume), countIn: Math.round(within(s.countIn, MOST_BEATS, DEFAULTS.countIn)), detailed: flag('detailed'), numbers: flag('numbers') };
}
