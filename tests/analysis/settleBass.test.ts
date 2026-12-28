import { expect, test } from 'vitest';
import type { ChordEvent } from '../../src/analysis/engine.ts';
import { formatChord } from '../../src/analysis/names.ts';
import { settleBass } from '../../src/analysis/settleBass.ts';
import type { Quality } from '../../src/analysis/types.ts';

const C = 0, D = 2, E = 4, F = 5, G = 7, A = 9, B = 11;
/** [start, root, bass, quality] */
const list = (...rows: [number, number, number, Quality?][]): ChordEvent[] => rows.map(([startSec, root, bass, quality = 'maj'], i) => ({ id: i + 1, startSec, label: root < 0 ? null : { root, quality, bass }, revised: false }));
const read = (events: ChordEvent[], until: number, held?: Map<number, number>) => settleBass(events, until, held).map((e) => `${e.startSec} ${formatChord(e.label, null)}`);

test('a bass that walks under a held chord does not rename it', () => expect(read(list([0, C, C], [1, C, D], [1.5, C, E], [2, C, F], [2.5, G, G]), 4)).toEqual(['0 C', '2.5 G']));
test('the note the chord starts on counts most', () => { expect(read(list([0, A, C + 1], [0.7, A, A], [1.6, D, D]), 3)).toEqual(['0 A/C#', '1.6 D']); expect(read(list([0, G, B], [0.4, G, G], [2.4, C, C]), 4)).toEqual(['0 G', '2.4 C']); });
test('a bass that stays long enough earns its own name', () => expect(read(list([0, A, A], [2, A, C + 1], [4, D, D]), 6)).toEqual(['0 A', '2 A/C#', '4 D']));
test('chords that really change keep their own bass, however short', () => expect(read(list([0, A, A], [0.4, B, B, 'm7'], [0.8, A, C + 1], [1.2, D, D]), 2)).toEqual(['0 A', '0.4 Bm7', '0.8 A/C#', '1.2 D']));
test('a passing 7th is still the same chord', () => expect(read(list([0, E, E], [1, E, G + 1, '7'], [1.5, E, E], [2, A, A]), 3)).toEqual(['0 E', '2 A']));
test('silence ends a chord', () => expect(read(list([0, C, C], [1, -1, 0], [2, C, E], [3, F, F]), 4)).toEqual(['0 C', '1 N.C.', '2 C/E', '3 F']));
test('a name already heard is not taken back when the bass moves on', () => {
  const held = new Map<number, number>(), early = list([0, G, B]); expect(read(early, 0.6, held)).toEqual(['0 G/B']); held.set(1, B);
  expect(read(list([0, G, B], [0.6, G, G]), 1.9, held)).toEqual(['0 G/B']); expect(read(list([0, G, B], [0.6, G, G]), 3, held)).toEqual(['0 G/B', '0.6 G']);
});
test('leaves its input alone', () => { const x = list([0, C, C], [1, C, E], [1.4, G, G]), copy = structuredClone(x); settleBass(x, 3); expect(x).toEqual(copy); expect(settleBass([], 3)).toEqual([]); });
