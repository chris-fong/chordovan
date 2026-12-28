import type { ChordEvent } from '../analysis/engine.ts';
import { differs, findPlace, PRINT_HOP_S } from '../analysis/fingerprint.ts';
import type { BeatInBar } from '../analysis/rhythm.ts';
import { quantize } from '../analysis/quantize.ts';
import { settleBass } from '../analysis/settleBass.ts';
import { addPiece, cut, type Live, MAP_VERSION, type Piece, readingsOf, type Says, shown, type SongMap } from './songMap.ts';

/** The live analysis, as far as learning needs it. */
export interface Source { knownUntil: number; beatsFrom(sec: number): BeatInBar[]; readingAt(sec: number): Says }
export interface Shelf { save(s: SongMap): void; remove(id: string): void }

const LOOK_EVERY = 2, TAIL = 60, OTHER = 0.42, LOST_AFTER = 3, BLOCK = 44, STOP_S = 2;       // checks come every half second; a block is 2 s of prints
const SAVE_EVERY_S = 15, WORTH_S = 45, WORTH_MORE_S = 5, LONGEST_S = 480, FORGET_S = 60;

/** A part of a listen that is one song. `offset` turns seconds of the listen into seconds of the song. */
interface Part { start: number; end: number; id: string; offset: number; matched: boolean; lost: number; saved: number; title: string; told: boolean }

/**
 * Follows one listen after another. Recognises songs heard before by their sound, wherever they are picked up; notices when
 * the sound stops being that song; and adds what each listen taught to the song's map.
 */
export class Learner {
  readonly #songs = new Map<string, SongMap>();
  readonly #shelf: Shelf;
  readonly #now: () => number;
  #title = '';
  #prints: number[] = [];
  #dropped = 0;                                  // prints no longer kept, from the start of the listen
  #events: ChordEvent[] = [];
  #heard = new Map<number, number>();           // bass of the chords already heard, by event
  #parts: Part[] = [];
  #source: Source | null = null;
  #calls = 0;

  constructor(songs: SongMap[], shelf: Shelf, now: () => number = Date.now) { this.#shelf = shelf; this.#now = now; this.know(songs); }

  /** Songs heard on other days. */
  know(songs: SongMap[]): void {
    for (const s of songs) if (s.version === MAP_VERSION) this.#songs.set(s.id, s); else this.#shelf.remove(s.id);
  }

  /** The song a site knows by this name, if it was read whole. */
  named(key: string): SongMap | null { return [...this.#songs.values()].find((s) => s.key === key) ?? null; }
  /** Takes in a song that was read whole, in place of an older reading. */
  add(song: SongMap): void { const old = song.key ? this.named(song.key) : null; if (old) { this.#songs.delete(old.id); this.#shelf.remove(old.id); } this.#songs.set(song.id, song); this.#shelf.save(song); }

  /** A new listen: second 0 starts here. */
  begin(title: string): void { this.finish(); this.#title = title; this.#prints = []; this.#dropped = 0; this.#events = []; this.#heard.clear(); this.#source = null; this.#calls = 0; this.#parts = [this.#part(0)]; }
  /** Saves what has been learned. Nothing more is learned until `begin`. */
  finish(): void { if (this.#source && this.#parts.length) this.#commit(this.#last, this.#source.knownUntil); this.#source = null; this.#parts = []; }
  /** The player went round to the start of the song: what comes next may be what has just been learned. */
  split(): void { if (this.#source) this.#cutAt(this.#heardTo); }

  /** What the page calls the music. `sure` means the site announced a new track, which also ends the last song. */
  title(text: string, sure: boolean): void {
    const changed = text !== this.#title && this.#title !== '';
    this.#title = text;
    if (!this.#parts.length) return;
    if (sure && changed && this.#source && !this.#last.matched) this.#cutAt(this.#heardTo); else if (!this.#last.title) this.#last.title = text;
  }

  hear(prints: ArrayLike<number>): void { for (let i = 0; i < prints.length; i++) this.#prints.push(prints[i]); }

  /** Takes the latest news of the live analysis. */
  learn(events: ChordEvent[], source: Source): void {
    if (!this.#parts.length) return;
    this.#source = source;
    for (const e of events) { const i = this.#events.findLastIndex((q) => q.id === e.id); if (i < 0) this.#events.push(e); else this.#events[i] = e; }
    if (this.#calls++ % LOOK_EVERY === 0) this.#look();
    const part = this.#last, length = source.knownUntil - part.start;
    if (length >= LONGEST_S) this.#cutAt(source.knownUntil, true);
    else if (source.knownUntil - part.saved >= SAVE_EVERY_S) { part.saved = source.knownUntil; this.#commit(part, source.knownUntil); }
    this.#tidy();
  }

  /** What to show at a moment being heard: the song's map where there is one, the live reading elsewhere. */
  view(heard: number, source: Source): Live {
    const events = settleBass(this.#events, source.knownUntil, this.#heard);
    for (const e of events) if (e.label && e.startSec <= heard && !this.#heard.has(e.id)) this.#heard.set(e.id, e.label.bass);
    const near = source.beatsFrom(heard - 30), live: Live = { events: quantize(events, near), beats: near, knownUntil: source.knownUntil, reading: source.readingAt(heard) };
    const part = this.#parts.findLast((p) => p.start <= heard) ?? this.#parts[0], song = part?.matched ? this.#songs.get(part.id) : undefined;
    if (!song) return live;
    const to = part.end + part.offset;
    return shown(part.end === Infinity ? song : { ...song, pieces: song.pieces.filter((p) => p.from < to).map((p) => (p.to > to ? cut(p, p.from, to) : p)) }, part.offset, live, heard);
  }

  get #last(): Part { return this.#parts.at(-1)!; }
  get #heardTo(): number { return (this.#dropped + this.#prints.length) * PRINT_HOP_S; }
  #part(start: number): Part { return { start, end: Infinity, id: crypto.randomUUID(), offset: -start, matched: false, lost: 0, saved: start, title: this.#title, told: false }; }
  #slice(from: number, n: number): Uint32Array { const i = Math.max(0, from - this.#dropped); return Uint32Array.from(this.#prints.slice(i, Math.max(i, from + n - this.#dropped))); }

  /** Is this still the song it was taken for, or is it one that is known? */
  #look(): void {
    const part = this.#last, end = this.#dropped + this.#prints.length, first = Math.max(Math.round(part.start / PRINT_HOP_S), end - TAIL), tail = this.#slice(first, end - first);
    if (part.matched) {
      const d = this.#against(part.id, part.offset, first, tail);
      part.lost = d !== null && d > OTHER ? part.lost + 1 : 0;
      if (part.lost >= LOST_AFTER) this.#cutAt(Math.max(part.start, this.#turn(part, end)));
      return;
    }
    const still = Math.round(STOP_S / PRINT_HOP_S);
    if (tail.length > still && tail.subarray(-still).every((v) => v === 0)) { if (end * PRINT_HOP_S - part.start > STOP_S + 1) this.#cutAt(end * PRINT_HOP_S); else part.start = end * PRINT_HOP_S; part.offset = -part.start; return; }
    const place = findPlace(tail, [...this.#songs.values()].filter((s) => s.id !== part.id).flatMap((s) => s.pieces.map((p) => ({ id: s.id, prints: p.prints, from: p.from }))));
    if (!place) return;
    const offset = place.at - first * PRINT_HOP_S;
    // walk back: anything before that the map knows and that sounds different was something else
    let from = part.start;
    for (let f = first - BLOCK; f >= Math.round(part.start / PRINT_HOP_S); f -= BLOCK) { const d = this.#against(place.id, offset, f, this.#slice(f, BLOCK), 20); if (d !== null && d > OTHER) { from = (f + BLOCK) * PRINT_HOP_S; break; } }
    if (from > part.start) this.#cutAt(from); else { this.#songs.delete(part.id); if (part.saved > part.start) this.#shelf.remove(part.id); }
    Object.assign(this.#last, { id: place.id, offset, matched: true, saved: this.#last.start });
  }

  /** How much prints of the listen, from print `f` on, differ from the song at that place. Null where the song is not known. */
  #against(id: string, offset: number, f: number, prints: Uint32Array, least?: number): number | null {
    const at = f * PRINT_HOP_S + offset;
    for (const p of this.#songs.get(id)?.pieces ?? []) {
      const i = Math.round((at - p.from) / PRINT_HOP_S);
      if (i < 0 || i + prints.length > p.prints.length) continue;
      return differs(prints, p.prints.subarray(i, i + prints.length), least);
    }
    return null;
  }

  /** The moment a part stopped being its song: after the last short stretch that still agreed. */
  #turn(part: Part, end: number): number {
    const step = 10, from = Math.round(part.start / PRINT_HOP_S);
    for (let f = end - step; f > Math.max(from, end - 4 * TAIL); f -= step) { const d = this.#against(part.id, part.offset, f, this.#slice(f, step), step / 2); if (d !== null && d < 0.36) return (f + step) * PRINT_HOP_S; }
    return (end - 2 * TAIL) * PRINT_HOP_S;
  }

  /** Ends the current part at a moment and starts the next. `same` keeps to the same song. */
  #cutAt(sec: number, same = false): void {
    const part = this.#last;
    part.end = sec;
    this.#commit(part, Math.min(sec, this.#source!.knownUntil));
    const known = this.#songs.has(part.id);
    this.#parts.push(same && known ? { ...part, start: sec, end: Infinity, matched: true, lost: 0, saved: sec } : this.#part(sec));
    this.#parts = this.#parts.slice(-4);
  }

  #commit(part: Part, to: number): void {
    if (to - part.start < (part.matched ? WORTH_MORE_S : WORTH_S)) return;
    const first = Math.round(part.start / PRINT_HOP_S), prints = this.#slice(first, Math.round((to - part.start) / PRINT_HOP_S)), move = part.offset, source = this.#source!;
    if (prints.filter((v) => v !== 0).length < prints.length / 2) return;
    const events = quantize(settleBass(this.#events, to), source.beatsFrom(part.start)).filter((e) => e.startSec < to), i = Math.max(0, events.findLastIndex((e) => e.startSec <= part.start));
    const piece: Piece = { from: part.start + move, to: to + move, prints, readings: readingsOf(source, part.start, to, move), chords: events.slice(i).map((e) => ({ startSec: Math.max(e.startSec, part.start) + move, label: e.label })), beats: source.beatsFrom(part.start).filter((b) => b.t < to).map((b) => ({ ...b, t: b.t + move })) };
    const known = part.matched ? this.#songs.get(part.id) : undefined, base: SongMap = known ?? { id: part.id, version: MAP_VERSION, title: part.title, heardAt: 0, pieces: [] }, song = { ...addPiece(base, piece), heardAt: this.#now() }, news = song.pieces.some((p, k) => p !== base.pieces[k]);
    if (!news && part.told) return;                                      // nothing new, and its last hearing is on record
    part.told = true;
    this.#songs.set(song.id, song); this.#shelf.save(song);
  }

  #tidy(): void {
    const keep = Math.floor((this.#last.start - FORGET_S) / PRINT_HOP_S) - this.#dropped;
    if (keep > 1000) { this.#prints.splice(0, keep); this.#dropped += keep; const t = this.#dropped * PRINT_HOP_S, i = this.#events.findLastIndex((e) => e.startSec <= t); if (i > 0) this.#events.splice(0, i); }
  }
}
