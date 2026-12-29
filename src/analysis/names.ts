import type { ChordLabel, ChordParts, Key, Quality } from './types.ts';

const PLAIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTERS = 'CDEFGAB', LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11];
const FIFTHS = 'FCGDAEB';

/** Sharps in the key signature; flats are negative. */
export function keySignature(key: Key): number {
  const major = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12, n = (major * 7) % 12;
  return n > 6 ? n - 12 : n;
}

/** Position on the line of fifths (F = -1, C = 0, G = 1) to a name. */
function fifthName(n: number): string {
  const step = n + 1, sharps = Math.floor(step / 7);
  return FIFTHS[((step % 7) + 7) % 7] + (sharps > 0 ? '#'.repeat(sharps) : 'b'.repeat(-sharps));
}

export function spellRoot(pc: number, key: Key | null): string {
  if (!key) return PLAIN[pc];
  const centre = keySignature(key) + 2, base = (pc * 7) % 12;
  let best = '', bestDistance = Infinity;
  for (const n of [base - 12, base]) {
    const name = fifthName(n), distance = Math.abs(n - centre) + (key.mode === 'minor' && n < centre ? 0.5 : 0);
    if (name.length <= 2 && distance < bestDistance) { best = name; bestDistance = distance; }
  }
  return best;
}

/** Letters to count up from the root for each distance in semitones. */
function letterSteps(semitones: number, quality: Quality): number {
  if (semitones === 6) return /b5|dim/.test(quality) ? 4 : 3;
  if (semitones === 8) return /aug|#5/.test(quality) ? 4 : 5;
  if (semitones === 9 && quality === 'dim7') return 6;
  return [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6][semitones];
}

function spellBass(root: string, rootPc: number, bass: number, quality: Quality): string {
  const semitones = (bass - rootPc + 12) % 12;
  const letter = (LETTERS.indexOf(root[0]) + letterSteps(semitones, quality)) % 7;
  const shift = ((bass - LETTER_PITCH[letter] + 18) % 12) - 6;
  return Math.abs(shift) > 1 ? PLAIN[bass] : LETTERS[letter] + (shift > 0 ? '#' : shift < 0 ? 'b' : '');
}

const WRITTEN: Partial<Record<Quality, string>> = { maj: '', min: 'm', aug: '+', mmaj7: 'm(maj7)', m7sus4: 'm7(sus4)', '69': '6/9' };
const suffix = (q: Quality): string => WRITTEN[q] ?? q;

/**
 * A diminished chord from outside the key leads up to the chord a half step above it, so its root is written with a sharp:
 * D#m7b5 before Em, G#dim7 before Am. Borrowed major chords, Ab and Bb in C, keep their flats.
 */
function spellChordRoot(c: ChordLabel, key: Key | null): string {
  const usual = spellRoot(c.root, key), home = key && (key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12);
  if (!/^(dim|m7b5)/.test(c.quality) || !usual.endsWith('b') || (home !== null && [0, 2, 4, 5, 7, 9, 11].includes((c.root - home + 12) % 12))) return usual;
  return fifthName((c.root * 7) % 12 < 6 ? ((c.root * 7) % 12) + 12 : (c.root * 7) % 12);
}

function spell(c: ChordLabel, key: Key | null): ChordParts {
  const root = spellChordRoot(c, key);
  return { root, quality: suffix(c.quality), bass: c.bass === c.root ? null : spellBass(root, c.root, c.bass, c.quality) };
}

/** The plain triad under a chord: Dmaj9 is D, Em7 is Em. Suspended, diminished and augmented chords keep their name. */
export const simple = (q: Quality): Quality => (/^(dim|m7b5)/.test(q) ? 'dim' : /aug|#5/.test(q) ? 'aug' : /^m(?!aj)/.test(q) ? 'min' : /sus4/.test(q) ? 'sus4' : q === 'sus2' ? 'sus2' : 'maj');

/** The same chord as a number: 1 on the home note of the key, or of its relative major in a minor key, as hymn books count. */
export function numberParts(c: ChordLabel, key: Key): ChordParts {
  const home = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12, down = (pc: number): number => (pc - home + 12) % 12;
  const p = spell({ ...c, root: down(c.root), bass: down(c.bass) }, { tonic: 0, mode: 'major' }), number = (n: string): string => signs(n.slice(1)) + (LETTERS.indexOf(n[0]) + 1);
  return { root: number(p.root), quality: signs(p.quality), bass: p.bass && number(p.bass) };
}

export function formatChord(c: ChordLabel | null, key: Key | null): string {
  if (!c) return 'N.C.';
  const p = spell(c, key);
  return p.root + p.quality + (p.bass ? '/' + p.bass : '');
}

export const signs = (s: string): string => s.replaceAll('#', '\u266F').replaceAll('b', '\u266D');

export function chordParts(c: ChordLabel, key: Key | null): ChordParts {
  const p = spell(c, key);
  return { root: signs(p.root), quality: signs(p.quality), bass: p.bass && signs(p.bass) };
}
