import { keyAt, keyFits } from './key.ts';
import { keySignature, signs, spellRoot } from './names.ts';
import { TONES } from './slash.ts';
import type { ChordLabel, Key } from './types.ts';

/** Sharps in the signature, flats negative. `key` is null while major and relative minor cannot be told apart. */
export interface KeyReading { signature: number; key: Key | null }

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], RAISED = 11;
// Evidence per second: a chord note outside the scale, the home chord, the chord a fifth up, and the overall pitch content
const OUTSIDE = 0.55, HOME = 0.3, FIFTH = 0.12, PROFILE = 0.6, MEMORY_S = 8;
// Seconds' worth of evidence it takes to change key; seconds and lead before anything is said; lead to tell major from minor
const CHANGE = 6, FIRST_S = 4, FIRST_LEAD = 0.4, MODE_LEAD = 0.8, NEW_KEY_S = 8;

interface Section { from: number; reading: KeyReading | null }

/** Finds the key of every part of the song from everything heard so far: as few keys as still fit. */
export class KeyTracker {
  #pieces: { t: number; dur: number; evidence: Float32Array }[] = [];
  #pitches = new Float64Array(12);
  #now = 0;
  #sections: Section[] | null = null;
  readonly #keepS: number;

  constructor(keepS = 600) { this.#keepS = keepS; }

  reset(): void { this.#pieces = []; this.#pitches = new Float64Array(12); this.#now = 0; this.#sections = null; }

  /** The next stretch of sound: its chord, how long it lasts, and its pitch content. `at` is when it starts, if not right after the last. */
  push(label: ChordLabel | null, durSec: number, chromaSum: ArrayLike<number>, at = this.#now): void {
    this.#now = at + durSec;
    if (!label) return;
    const fade = Math.exp(-durSec / MEMORY_S);
    for (let i = 0; i < 12; i++) this.#pitches[i] = this.#pitches[i] * fade + chromaSum[i];
    const fits = keyFits(this.#pitches), notes = [0, ...TONES[label.quality]].map((t) => (label.root + t) % 12), isMinor = TONES[label.quality].includes(3);
    const evidence = Float32Array.from({ length: 24 }, (_, k) => {
      const { tonic, mode } = keyAt(k), scale = mode === 'major' ? MAJOR : MINOR, step = (label.root - tonic + 12) % 12;
      // the raised 7th of a minor key belongs, but not as much as the rest
      const outside = notes.reduce((sum, n) => { const s = (n - tonic + 12) % 12; return sum + (scale.includes(s) ? 0 : mode === 'minor' && s === RAISED ? 0.5 : 1); }, 0);
      const home = step === 0 && isMinor === (mode === 'minor') ? HOME : step === 7 && !isMinor ? FIFTH : 0;
      return durSec * (home - OUTSIDE * outside + PROFILE * fits[k]);
    });
    this.#pieces.push({ t: at, dur: durSec, evidence });
    while (this.#pieces[0].t < this.#now - this.#keepS) this.#pieces.shift();
    this.#sections = null;
  }

  /** The key at the end of what has been heard. */
  get current(): KeyReading | null { return this.#read().at(-1)?.reading ?? null; }
  /** The key at any moment already heard. The first one also covers the time before it. */
  at(sec: number): KeyReading | null { const all = this.#read(); return (all.findLast((s) => s.from <= sec) ?? all[0])?.reading ?? null; }

  #read(): Section[] {
    if (this.#sections) return this.#sections;
    const pieces = this.#pieces, out: Section[] = this.#sections = [];
    if (pieces.reduce((a, p) => a + p.dur, 0) < FIRST_S) return out;
    let score = Float64Array.from(pieces[0].evidence);
    const back = pieces.map(() => new Uint8Array(24)), path = new Uint8Array(pieces.length), best = (d: Float64Array): number => { let b = 0; for (let k = 1; k < 24; k++) if (d[k] > d[b]) b = k; return b; };
    for (let i = 1; i < pieces.length; i++) {
      const top = best(score);
      score = score.map((v, k) => { const stay = v >= score[top] - CHANGE; back[i][k] = stay ? k : top; return (stay ? v : score[top] - CHANGE) + pieces[i].evidence[k]; });
    }
    path[pieces.length - 1] = best(score);
    for (let i = pieces.length - 1; i > 0; i--) path[i - 1] = back[i][path[i]];
    for (let i = 0; i < pieces.length;) {
      const total = new Float64Array(24), k = path[i], from = pieces[i].t, before = out.at(-1)?.reading;
      for (; i < pieces.length && path[i] === k; i++) for (let j = 0; j < 24; j++) total[j] += pieces[i].evidence[j];
      const key = keyAt(k), signature = keySignature(key), relative = k < 12 ? 12 + ((k + 9) % 12) : (k - 12 + 3) % 12;
      const others = Math.max(...[...total].filter((_, j) => keySignature(keyAt(j)) !== signature));
      const unproven = total[k] - others < FIRST_LEAD || (before && i === pieces.length && this.#now - from < NEW_KEY_S);
      out.push({ from, reading: unproven ? before ?? null : { signature, key: total[k] - total[relative] >= MODE_LEAD ? key : null } });
    }
    return out;
  }
}

export function formatKey({ signature, key }: KeyReading): string {
  const marks = signature === 0 ? '' : `${Math.abs(signature)}${signature > 0 ? '\u266F' : '\u266D'}`;
  if (!key) return marks || 'No \u266F or \u266D';
  return `${signs(spellRoot(key.tonic, key))} ${key.mode}${marks && ', ' + marks}`;
}
