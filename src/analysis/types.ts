export type Quality =
  | 'maj' | 'min' | '7' | 'maj7' | 'm7' | 'sus2' | 'sus4' | 'add9' | '6' | 'dim' | 'aug' | 'm7b5'
  | '9' | 'maj9' | 'm9' | '11' | '13' | '7b9' | '7#9' | '7b5' | '7#5' | 'dim7' | '7sus4';

/** Pitch classes, C = 0. */
export interface ChordLabel { root: number; quality: Quality; bass: number }

export interface Key { tonic: number; mode: 'major' | 'minor' }

/** A chord split for drawing, with real sharp and flat signs. */
export interface ChordParts { root: string; quality: string; bass: string | null }
