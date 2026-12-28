/** Thrown when the sound is in a form this cannot put together. */
export class UnknownSound extends Error {}
interface Part { time: number; bytes: Uint8Array }

const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CLUSTER = 0x1f43b675, TIMECODE = 0xe7;
/** A WebM number: its value and length. Value -1 stands for "size not given". */
function vint(b: Uint8Array, at: number, keepMark: boolean): { value: number; length: number } | null {
  const first = b[at];
  if (!first) return null;
  const length = Math.clz32(first) - 23;
  if (at + length > b.length) return null;
  let value = keepMark ? first : first & ((1 << (8 - length)) - 1), all = !keepMark && value === (1 << (8 - length)) - 1;
  for (let i = 1; i < length; i++) { value = value * 256 + b[at + i]; all &&= b[at + i] === 255; }
  return { value: all ? -1 : value, length };
}

/** Walks one unbroken run of WebM. What is cut off at its end is left out. */
function webm(b: Uint8Array, head: Map<number, Uint8Array>, parts: Part[]): void {
  for (let at = 0; at < b.length; ) {
    const id = vint(b, at, true), size = id && vint(b, at + id.length, false);
    if (!id || !size) return;
    const body = at + id.length + size.length;
    if (id.value === SEGMENT) { at = body; continue; }                         // holds all the rest
    let end = body + size.value;
    if (size.value < 0) { if (id.value !== CLUSTER) return; end = body; for (;;) { const q = vint(b, end, true), s = q && vint(b, end + q.length, false); if (!q || !s || s.value < 0 || [CLUSTER, EBML, SEGMENT].includes(q.value)) break; const next = end + q.length + s.length + s.value; if (next > b.length) break; end = next; } }
    if (end > b.length) return;
    const bytes = b.subarray(at, end);
    if (id.value === CLUSTER) { for (let p = body; p < end; ) { const q = vint(b, p, true), s = q && vint(b, p + q.length, false); if (!q || !s) break; const from = p + q.length + s.length; if (q.value === TIMECODE) { let time = 0; for (let i = 0; i < s.value; i++) time = time * 256 + b[from + i]; parts.push({ time, bytes }); break; } p = from + s.value; } } else if (id.value === EBML || id.value === INFO || id.value === TRACKS) { if (!head.has(id.value)) head.set(id.value, bytes); }
    at = end;
  }
}

const name = (b: Uint8Array, at: number): string => String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
const u32 = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const boxSize = (b: Uint8Array, at: number, end: number): number => { const s = u32(b, at); return s === 1 ? u32(b, at + 8) * 2 ** 32 + u32(b, at + 12) : s === 0 ? end - at : s; };
/** Start time of a movie fragment, in its own units. */
function fragmentTime(b: Uint8Array, from: number, end: number): number | null {
  for (let at = from; at + 8 <= end; ) {
    const size = boxSize(b, at, end), n = name(b, at);
    if (size < 8) return null;
    if (n === 'traf') return fragmentTime(b, at + 8, at + size);
    if (n === 'tfdt') return b[at + 8] === 1 ? u32(b, at + 12) * 2 ** 32 + u32(b, at + 16) : u32(b, at + 12);
    at += size;
  }
  return null;
}

/** The same for fragmented MP4. */
function mp4(b: Uint8Array, head: Map<number, Uint8Array>, parts: Part[]): void {
  let open: { time: number; from: number } | null = null;
  for (let at = 0; at + 8 <= b.length; ) {
    const size = boxSize(b, at, b.length), end = at + size, n = name(b, at);
    if (size < 8 || end > b.length) return;
    if (n === 'ftyp' || n === 'moov') { const k = n === 'ftyp' ? 0 : 1; if (!head.has(k)) head.set(k, b.subarray(at, end)); }
    if (n === 'moof') { const time = fragmentTime(b, at + 8, end); open = time === null ? null : { time, from: at }; }
    if (n === 'mdat' && open) { parts.push({ time: open.time, bytes: b.subarray(open.from, end) }); open = null; }
    at = end;
  }
}

/**
 * Puts together a playable file from what a player was fed while it skipped about. Each run is what arrived without a break;
 * pieces are put in order of their own time, once each, and those cut off are left out.
 */
export function assemble(runs: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const head = new Map<number, Uint8Array>(), parts: Part[] = [], starts = runs.find((r) => r.length >= 8);
  if (!starts) throw new UnknownSound('no sound');
  const matroska = runs.some((r) => r.length >= 4 && u32(r, 0) === EBML);
  if (!matroska && !runs.some((r) => r.length >= 8 && name(r, 0) === 'ftyp')) throw new UnknownSound('neither WebM nor MP4');
  for (const r of runs) (matroska ? webm : mp4)(r, head, parts);
  const kept: Part[] = [];
  for (const p of parts.sort((a, b) => a.time - b.time || b.bytes.length - a.bytes.length)) if (p.time !== kept.at(-1)?.time) kept.push(p);
  const list = matroska ? [head.get(EBML), Uint8Array.of(0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255), head.get(INFO), head.get(TRACKS)] : [head.get(0), head.get(1)];
  if (list.some((h) => !h) || !kept.length) throw new UnknownSound('its beginning is missing');
  const all = [...(list as Uint8Array[]), ...kept.map((p) => p.bytes)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}
