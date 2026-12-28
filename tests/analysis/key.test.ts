import { expect, test } from 'vitest';
import { estimateKey } from '../../src/analysis/key.ts';

test('C major scale is C major', () =>
  expect(estimateKey(Float32Array.from([5, 0, 3, 0, 4, 3, 0, 5, 0, 3, 0, 2]))).toEqual({ tonic: 0, mode: 'major' }));
test('the same shape moved up a fourth is F major', () =>
  expect(estimateKey(Float32Array.from([5, 0, 3, 0, 2, 5, 0, 3, 0, 4, 3, 0]))).toEqual({ tonic: 5, mode: 'major' }));
test('flat chroma has no key', () => expect(estimateKey(new Float32Array(12).fill(1))).toBeNull());
test('silence has no key', () => expect(estimateKey(new Float32Array(12))).toBeNull());
