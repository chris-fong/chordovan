import { expect, test } from 'vitest';
import { firstGap, join } from '../../src/extension/ranges.ts';
test('stretches that touch or overlap become one', () => { expect(join([[0, 10], [30, 40]], [[9, 20], [20.1, 30]])).toEqual([[0, 40]]); expect(join([], [[5, 6], [0, 1]])).toEqual([[0, 1], [5, 6]]); });
test('the list given is left as it was', () => { const a: [number, number][] = [[0, 10]]; join(a, [[5, 20]]); expect(a).toEqual([[0, 10]]); });
test('finds the first missing part', () => { expect(firstGap([], 100)).toBe(0); expect(firstGap([[0, 40], [60, 100]], 100)).toBe(40); expect(firstGap([[0.1, 99.8]], 100)).toBeNull(); expect(firstGap([[20, 100]], 100)).toBe(0); });
