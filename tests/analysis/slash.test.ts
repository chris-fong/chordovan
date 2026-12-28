import { expect, test } from 'vitest';
import { renameByBass } from '../../src/analysis/slash.ts';
import type { Quality } from '../../src/analysis/types.ts';

const C = 0, D = 2, E = 4, F = 5, G = 7, A = 9, B = 11;
test.each<[number, Quality, number, number, Quality, number]>([
  [A, 'm7', C, C, '6', C], [C, '6', A, A, 'm7', A], [C, 'sus2', G, G, 'sus4', G], [C, 'sus4', F, F, 'sus2', F], [C, 'aug', E, E, 'aug', E],
  [G, 'maj', B, G, 'maj', B], [A, 'm7', A, A, 'm7', A], [B, 'dim7', D, D, 'dim7', D],
])('%i %s over %i', (root, quality, bass, r2, q2, b2) => expect(renameByBass({ root, quality, bass })).toEqual({ root: r2, quality: q2, bass: b2 }));
