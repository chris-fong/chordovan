import { expect, test } from 'vitest';
import { aiffToWav } from '../../src/web/aiff.ts';

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0)), u32 = (n: number): number[] => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], u16 = (n: number): number[] => [(n >> 8) & 255, n & 255];
const RATE = [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0];                  // 44100 as an 80-bit number
const chunk = (id: string, body: number[]): number[] => [...text(id), ...u32(body.length), ...body, ...(body.length % 2 ? [0] : [])];
function aiff(bits: number, data: number[], channels = 1, type: string | null = null, before: number[] = []): Uint8Array {
  const frames = data.length / channels / (bits / 8), comm = [...u16(channels), ...u32(frames), ...u16(bits), ...RATE, ...(type ? [...text(type), 0, 0] : [])];
  const body = [...text(type ? 'AIFC' : 'AIFF'), ...before, ...chunk('COMM', comm), ...chunk('SSND', [0, 0, 0, 0, 0, 0, 0, 0, ...data])];
  return Uint8Array.from([...text('FORM'), ...u32(body.length), ...body]);
}
const wav = (b: Uint8Array): { format: number; channels: number; rate: number; bits: number; data: number[] } => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return { format: v.getUint16(20, true), channels: v.getUint16(22, true), rate: v.getUint32(24, true), bits: v.getUint16(34, true), data: [...b.subarray(44, 44 + v.getUint32(40, true))] }; };

test('16 bits: the bytes of each number change places', () => expect(wav(aiffToWav(aiff(16, [1, 2, 3, 4], 2))!)).toEqual({ format: 1, channels: 2, rate: 44100, bits: 16, data: [2, 1, 4, 3] }));
test('24 bits', () => expect(wav(aiffToWav(aiff(24, [1, 2, 3, 4, 5, 6]))!)).toMatchObject({ bits: 24, data: [3, 2, 1, 6, 5, 4] }));
test('8 bits are signed in one and not in the other', () => expect(wav(aiffToWav(aiff(8, [0, 127, 128, 255]))!).data).toEqual([128, 255, 0, 127]));
test('already the other way round (sowt), as Logic writes it', () => expect(wav(aiffToWav(aiff(16, [1, 2, 3, 4], 1, 'sowt'))!).data).toEqual([1, 2, 3, 4]));
test('floating point', () => expect(wav(aiffToWav(aiff(32, [1, 2, 3, 4], 1, 'fl32'))!)).toMatchObject({ format: 3, bits: 32, data: [4, 3, 2, 1] }));
test('other parts of odd length in between', () => expect(wav(aiffToWav(aiff(16, [1, 2], 1, null, chunk('NAME', text('abc'))))!).data).toEqual([2, 1]));
test('a file cut off early keeps what is there, in whole frames', () => expect(wav(aiffToWav(aiff(16, [1, 2, 3, 4, 5, 6, 7, 8], 2).subarray(0, -2))!).data).toEqual([2, 1, 4, 3]));
test.each([['no AIFF', Uint8Array.from(text('RIFF0000WAVE'))], ['nothing', new Uint8Array(0)], ['a packed kind', aiff(16, [1, 2], 1, 'ima4')], ['no sound in it', Uint8Array.from([...text('FORM'), ...u32(4), ...text('AIFF')])]])('%s: null', (_, b) => expect(aiffToWav(b)).toBeNull());
