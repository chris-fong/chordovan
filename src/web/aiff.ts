const name = (v: DataView, at: number): string => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

/** Chrome and Firefox do not know AIFF. Inside it is plain sound, so it is rewritten as WAV. Null when it is something else, or packed. */
export function aiffToWav(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (b.length < 12) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), kind = name(v, 8);
  if (name(v, 0) !== 'FORM' || (kind !== 'AIFF' && kind !== 'AIFC')) return null;
  let about: { channels: number; bits: number; rate: number; type: string } | null = null, from = 0, to = 0;
  for (let at = 12; at + 8 <= b.length; ) {
    const id = name(v, at), size = v.getUint32(at + 4), body = at + 8;
    if (id === 'COMM' && body + 18 <= b.length) {
      const power = (v.getUint16(body + 8) & 0x7fff) - 16383, rate = Math.round(v.getUint32(body + 10) * 2 ** (power - 31));
      about = { channels: v.getUint16(body), bits: v.getUint16(body + 6), rate, type: kind === 'AIFC' && body + 22 <= b.length ? name(v, body + 18) : 'NONE' };
    }
    if (id === 'SSND' && body + 8 <= b.length) { from = body + 8 + v.getUint32(body); to = Math.min(b.length, body + size); }
    at = body + size + (size % 2);
  }
  if (!about || to <= from) return null;
  const { channels, rate, type } = about, float = /^(fl32|FL32|fl64|FL64)$/.test(type), bits = /64$/.test(type) ? 64 : float ? 32 : Math.ceil(about.bits / 8) * 8, width = bits / 8;
  if (!['NONE', 'twos', 'sowt', 'in24', 'in32'].includes(type) && !float) return null;
  if (!channels || !rate || !width || width > 8) return null;
  const length = Math.floor((to - from) / (width * channels)) * width * channels, out = new Uint8Array(44 + length), w = new DataView(out.buffer);
  const put = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); w.setUint32(4, 36 + length, true); put(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, float ? 3 : 1, true); w.setUint16(22, channels, true);
  w.setUint32(24, rate, true); w.setUint32(28, rate * channels * width, true); w.setUint16(32, channels * width, true); w.setUint16(34, bits, true); put(36, 'data'); w.setUint32(40, length, true);
  if (type === 'sowt' && width > 1) out.set(b.subarray(from, from + length), 44);
  else if (width === 1) for (let i = 0; i < length; i++) out[44 + i] = b[from + i] ^ 128;
  else for (let i = 0; i < length; i += width) for (let k = 0; k < width; k++) out[44 + i + k] = b[from + i + width - 1 - k];
  return out;
}
