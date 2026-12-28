import type { KeyReading } from './keyTracker.ts';
import { keySignature } from './names.ts';
import type { ChordLabel, Key } from './types.ts';

const up = (pc: number, n: number): number => (((pc + n) % 12) + 12) % 12;

/** Whole semitones, an octave either way. */
export const clampSemitones = (n: number): number => Math.max(-12, Math.min(12, Math.round(n) || 0));

export const transposeChord = (c: ChordLabel | null, semitones: number): ChordLabel | null => c && { ...c, root: up(c.root, semitones), bass: up(c.bass, semitones) };

const majorOf = (signature: number): Key => ({ tonic: up(0, signature * 7), mode: 'major' });
/** The key to spell chords in: with the mode unknown, the major key with the same signature will do. */
export const spellingKey = (k: KeyReading | null): Key | null => k && (k.key ?? majorOf(k.signature));

export function transposeKey(k: KeyReading, semitones: number): KeyReading {
  const from = spellingKey(k)!, moved = { ...from, tonic: up(from.tonic, semitones) };
  return { signature: keySignature(moved), key: k.key && moved };
}
