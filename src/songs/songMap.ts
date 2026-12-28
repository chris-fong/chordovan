import type { ChordEvent, Reading } from '../analysis/engine.ts';
import { PRINT_HOP_S } from '../analysis/fingerprint.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import type { ChordLabel } from '../analysis/types.ts';

declare const __ANALYSIS__: string | undefined;
/** Which analysis made a map. The build fills in a mark of the analysis code itself, so any change to it makes older maps be read again. */
export const MAP_VERSION: string = typeof __ANALYSIS__ === 'string' ? __ANALYSIS__ : 'source';
const READ_EVERY_S = 0.5, AS_LONG = 1.2, SLIVER_S = 1, BACK_S = 30, AHEAD_S = 40, KNOWN_IDS = 1e6;

export type Says = Pick<Reading, 'key' | 'bpm' | 'meter'>;
/** What one uninterrupted listen taught, in the song's own seconds. `readings` holds changes only. */
export interface Piece { from: number; to: number; prints: Uint32Array; chords: { startSec: number; label: ChordLabel | null }[]; beats: BeatInBar[]; readings: ({ t: number } & Says)[] }
/** Everything known of a song: pieces in order, never overlapping. Second 0 is wherever the first listen began. */
/** `key` is what a site calls the song, where it was read whole: then second 0 is the player's own. */
export interface SongMap { id: string; key?: string; version: string; title: string; heardAt: number; pieces: Piece[] }

/** Key, tempo and time signature between two moments, as changes only, each on the very beat it happens. `move` is added to the times. */
export function readingsOf(source: { readingAt(sec: number): Says; beatsFrom(sec: number): BeatInBar[] }, from: number, to: number, move = 0): Piece['readings'] {
  const out: Piece['readings'] = [];
  const times = source.beatsFrom(from).map((b) => b.t).filter((t) => t > from && t < to), on = (t: number): boolean => { const k = times.findLastIndex((q) => q <= t + READ_EVERY_S); return k >= 0 && Math.abs(times[k] - t) < READ_EVERY_S; };
  // between beats only where there are none for a while, as in a lull
  for (let t = from; t < to; t += READ_EVERY_S) if (t === from || !on(t)) times.push(t);
  for (const t of times.sort((a, b) => a - b)) { const { key, bpm, meter } = source.readingAt(t), r = { t: t + move, key, bpm, meter }, last = out.at(-1); if (!last || JSON.stringify({ ...last, t: 0 }) !== JSON.stringify({ ...r, t: 0 })) out.push(r); }
  return out;
}

/** The part of a piece between two moments. */
export function cut(p: Piece, from: number, to: number): Piece {
  const a = Math.max(from, p.from), z = Math.min(to, p.to), first = Math.round((a - p.from) / PRINT_HOP_S);
  const start = <T>(list: T[], time: (x: T) => number, moved: (x: T) => T): T[] => { const i = list.findLastIndex((x) => time(x) <= a); return [...(i >= 0 ? [moved(list[i])] : []), ...list.slice(i + 1)].filter((x) => time(x) < z); };
  return {
    from: a, to: z, prints: p.prints.slice(first, first + Math.round((z - a) / PRINT_HOP_S)), beats: p.beats.filter((b) => b.t >= a && b.t < z),
    chords: start(p.chords, (c) => c.startSec, (c) => ({ ...c, startSec: a })), readings: start(p.readings, (r) => r.t, (r) => ({ ...r, t: a })),
  };
}

/** Adds a listen. Where it overlaps an older one, the clearly longer of the two stays, because tempo, bars and key are judged by the whole. */
export function addPiece(song: SongMap, fresh: Piece): SongMap {
  let added = [fresh];
  const kept: Piece[] = [];
  const without = (p: Piece, from: number, to: number): Piece[] => [cut(p, p.from, from), cut(p, to, p.to)].filter((q) => q.to - q.from >= SLIVER_S);
  for (const old of song.pieces) {
    if (fresh.to - fresh.from > AS_LONG * (old.to - old.from)) kept.push(...(old.to <= fresh.from || old.from >= fresh.to ? [old] : without(old, fresh.from, fresh.to)));
    else { kept.push(old); added = added.flatMap((p) => (old.to <= p.from || old.from >= p.to ? [p] : without(p, old.from, old.to))); }
  }
  return { ...song, pieces: [...kept, ...added].sort((a, b) => a.from - b.from) };
}

export interface Live { events: ChordEvent[]; beats: BeatInBar[]; knownUntil: number; reading: Says }

/**
 * What to show `heard` seconds into a listen whose second 0 is second `offset` of a known song: the song's map where it
 * reaches, the live reading everywhere else. Times come out in seconds of this listen.
 */
export function shown(song: SongMap, offset: number, live: Live, heard: number): Live {
  const pieces = song.pieces.map((p) => ({ from: p.from - offset, to: p.to - offset, p })), covered = (t: number): boolean => pieces.some((q) => t >= q.from - 1e-6 && t < q.to);
  const events: ChordEvent[] = [];
  pieces.forEach((q, i) => {
    q.p.chords.forEach((c, k) => events.push({ id: KNOWN_IDS * (i + 1) + k, startSec: c.startSec - offset, label: c.label, revised: false }));
    // where the map ends, the live chord sounding there goes on
    const on = covered(q.to) || q.to > live.knownUntil ? undefined : live.events.findLast((e) => e.startSec <= q.to);
    if (on) events.push({ ...on, id: KNOWN_IDS * (i + 1) + q.p.chords.length, startSec: q.to });
  });
  events.push(...live.events.filter((e) => !covered(e.startSec) && !pieces.some((q) => e.startSec === q.to)));
  events.sort((a, b) => a.startSec - b.startSec);

  const near = (t: number): boolean => t >= heard - BACK_S && t <= heard + AHEAD_S, all: (BeatInBar & { source: number })[] = [];
  pieces.forEach((q, source) => { for (const b of q.p.beats) if (near(b.t - offset)) all.push({ ...b, t: b.t - offset, source }); });
  for (const b of live.beats) if (near(b.t) && !covered(b.t)) all.push({ ...b, source: -1 });
  all.sort((a, b) => a.t - b.t);
  let bar = 0;
  const beats: BeatInBar[] = [];
  all.forEach(({ source, ...b }, i) => {
    const last = all[i - 1];
    if (last && b.t - beats.at(-1)!.t < 0.1) return;                      // the same beat, from both sides of a seam
    bar = !last ? b.bar : last.source === source ? bar + Math.min(1, Math.max(0, b.bar - last.bar)) : b.at === 0 || b.at <= last.at ? bar + 1 : bar;
    beats.push({ ...b, bar });
  });

  let known = live.knownUntil;
  for (const q of pieces) if (q.from <= Math.max(heard, known) + 0.5 && q.to > known) known = q.to;
  const here = pieces.find((q) => heard >= q.from - 1e-6 && heard < q.to), said = here?.p.readings.findLast((r) => r.t <= heard + offset + 1e-6);
  return { events, beats, knownUntil: known, reading: here ? { key: said?.key ?? null, bpm: said?.bpm ?? null, meter: said?.meter ?? null } : live.reading };
}
