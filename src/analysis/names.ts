import type { ChordLabel, ChordParts, Key, Quality } from './types.ts';

const STANDARD: Partial<Record<Quality, Quality>> = {
  '9': '7', '11': '7', '13': '7', '7b9': '7', '7#9': '7', '7b5': '7', '7#5': '7', maj9: 'maj7', m9: 'm7', dim7: 'dim', '7sus4': 'sus4',
};

/** Reduces a jazz chord to the nearest standard one. */
export const toStandard = (q: Quality): Quality => STANDARD[q] ?? q;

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

const suffix = (q: Quality): string => (q === 'maj' ? '' : q === 'min' ? 'm' : q);

function spell(c: ChordLabel, key: Key | null): ChordParts {
  const root = spellRoot(c.root, key);
  return { root, quality: suffix(c.quality), bass: c.bass === c.root ? null : spellBass(root, c.root, c.bass, c.quality) };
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
