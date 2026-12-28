import { keyAt, keyFits } from './key.ts';
import { keySignature, signs, spellRoot } from './names.ts';
import { TONES } from './slash.ts';
import type { ChordLabel, Key } from './types.ts';

/** Sharps in the signature, flats negative. `key` is null while major and relative minor cannot be told apart. */
export interface KeyReading { signature: number; key: Key | null }

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10, 11];
// Evidence per second: a chord note outside the scale, the home chord, the chord a fifth up, and the overall pitch content
const OUTSIDE = 0.55, HOME = 0.3, FIFTH = 0.12, PROFILE = 0.6, MEMORY_S = 15;
const CHANGE_NEEDS = 4, FIRST_S = 4, FIRST_LEAD = 0.4, MODE_LEAD = 0.8;

/** Follows the key. Every key gathers evidence; none can fall further behind than a few seconds' worth, so a real change shows. */
export class KeyTracker {
  #belief = new Float64Array(24);
  #pitches = new Float64Array(12);
  #heard = 0;
  #best = -1;

  reset(): void { this.#belief = new Float64Array(24); this.#pitches = new Float64Array(12); this.#heard = 0; this.#best = -1; }

  push(label: ChordLabel | null, durSec: number, chromaSum: ArrayLike<number>): void {
    if (!label) return;
    const fade = Math.exp(-durSec / MEMORY_S);
    for (let i = 0; i < 12; i++) this.#pitches[i] = this.#pitches[i] * fade + chromaSum[i];
    this.#heard += durSec;
    const fits = keyFits(this.#pitches), notes = [0, ...TONES[label.quality]].map((t) => (label.root + t) % 12), isMinor = TONES[label.quality].includes(3);
    for (let k = 0; k < 24; k++) {
      const { tonic, mode } = keyAt(k), scale = mode === 'major' ? MAJOR : MINOR, step = (label.root - tonic + 12) % 12;
      const outside = notes.filter((n) => !scale.includes((n - tonic + 12) % 12)).length;
      const home = step === 0 && isMinor === (mode === 'minor') ? HOME : step === 7 && !isMinor ? FIFTH : 0;
      this.#belief[k] += durSec * (home - OUTSIDE * outside + PROFILE * fits[k]);
    }
    const top = Math.max(...this.#belief);
    for (let k = 0; k < 24; k++) this.#belief[k] = Math.max(this.#belief[k] - top, -CHANGE_NEEDS);
    this.#best = this.#belief.indexOf(0);
  }

  get current(): KeyReading | null {
    if (this.#best < 0 || this.#heard < FIRST_S) return null;
    const key = keyAt(this.#best), signature = keySignature(key), others = [...this.#belief].filter((_, k) => keySignature(keyAt(k)) !== signature);
    if (-Math.max(...others) < FIRST_LEAD) return null;
    const relative = this.#best < 12 ? 12 + ((this.#best + 9) % 12) : (this.#best - 12 + 3) % 12;
    return { signature, key: -this.#belief[relative] >= MODE_LEAD ? key : null };
  }
}

export function formatKey({ signature, key }: KeyReading): string {
  const marks = signature === 0 ? '' : `${Math.abs(signature)}${signature > 0 ? '\u266F' : '\u266D'}`;
  if (!key) return marks || 'No \u266F or \u266D';
  return `${signs(spellRoot(key.tonic, key))} ${key.mode}${marks && ', ' + marks}`;
}
