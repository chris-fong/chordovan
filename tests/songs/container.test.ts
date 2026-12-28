import { expect, test } from 'vitest';
import { assemble, UnknownSound } from '../../src/songs/container.ts';

const cat = (...a: (Uint8Array | number[])[]): Uint8Array => Uint8Array.from(a.flatMap((x) => [...x]));
const el = (id: number[], body: Uint8Array | number[]): Uint8Array => cat(id, [0x40 | (body.length >> 8), body.length & 255], body);
const cluster = (time: number, fill: number): Uint8Array => el([0x1f, 0x43, 0xb6, 0x75], cat(el([0xe7], [time >> 8, time & 255]), el([0xa3], Array(50).fill(fill))));
const EBML = el([0x1a, 0x45, 0xdf, 0xa3], [1, 2, 3]), SEGMENT = [0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255], INFO = el([0x15, 0x49, 0xa9, 0x66], [4]), TRACKS = el([0x16, 0x54, 0xae, 0x6b], [5]), CUES = el([0x1c, 0x53, 0xbb, 0x6b], [6, 6]);
const start = cat(EBML, SEGMENT, INFO, TRACKS, CUES), file = (...c: Uint8Array[]): Uint8Array => cat(EBML, SEGMENT, INFO, TRACKS, ...c);
const [a, b, c, d] = [cluster(0, 1), cluster(1000, 2), cluster(2000, 3), cluster(3000, 4)];

test('WebM: pieces are put in order, once each', () => expect(assemble([cat(start, c, d), cat(b, c), a])).toEqual(file(a, b, c, d)));
test('WebM: a piece cut off by a skip is left out, and its whole copy used', () => expect(assemble([cat(start, a, b.subarray(0, 30)), cat(b, c)])).toEqual(file(a, b, c)));
test('WebM: pieces that do not say how long they are', () => {
  const open = (x: Uint8Array): Uint8Array => cat(x.subarray(0, 4), [0x01, 255, 255, 255, 255, 255, 255, 255], x.subarray(6));
  expect(assemble([cat(start, open(a), open(b))])).toEqual(file(open(a), open(b)));
});
const box = (n: string, ...body: (Uint8Array | number[])[]): Uint8Array => { const x = cat(...body), size = x.length + 8; return cat([0, 0, size >> 8, size & 255], [...n].map((q) => q.charCodeAt(0)), x); };
const fragment = (time: number): Uint8Array => cat(box('moof', box('mfhd', [0, 0, 0, 0]), box('traf', box('tfhd', [0, 0, 0, 0]), box('tfdt', [0, 0, 0, 0, 0, 0, time >> 8, time & 255]))), box('mdat', Array(20).fill(time & 255)));
test('MP4: the same', () => { const top = cat(box('ftyp', [1]), box('moov', [2])); expect(assemble([cat(top, box('sidx', [3]), fragment(500)), cat(fragment(0), fragment(500)), fragment(900).subarray(0, 40)])).toEqual(cat(top, fragment(0), fragment(500))); });
test('anything else is refused', () => { expect(() => assemble([Uint8Array.from(Array(40).fill(7))])).toThrow(UnknownSound); expect(() => assemble([])).toThrow(UnknownSound); expect(() => assemble([cat(a, b)])).toThrow(UnknownSound); });
