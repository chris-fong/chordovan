import type { ChordEvent } from '../analysis/engine.ts';
import type { KeyReading } from '../analysis/keyTracker.ts';
import type { BeatInBar, Meter } from '../analysis/rhythm.ts';
import type { Piece } from '../songs/songMap.ts';
import type { Click } from './clickPlanner.ts';
import type { MediaEventName } from './session.ts';

/** Playback delay where a song cannot be read beforehand, in seconds. */
export const DELAY_S = 4;
export const PORT = 'chords';

export type Status = 'listening' | 'playing' | 'paused' | 'slow' | 'blocked' | 'failed' | 'reading' | 'advert' | 'refresh' | 'idle' | 'counting' | 'off';

/** A song read from end to end. Times are the player's own. */
export type WholeSong = Omit<Piece, 'prints'>;
/** Longer than this is a concert or a mix, and is followed live. */
export const LONGEST_SONG_S = 1200;
/** Share of the progress bar that is loading the sound; the rest is reading it. */
export const LOADED = 0.4;

/** Background to the hidden page. */
export type ToOffscreen = { to: 'offscreen'; type: 'start'; tabId: number; epoch: number };
export type StartReply = { ok: true } | { ok: false; error: string };
/** Hidden page to the background: capture is over and the page can be closed. */
export type ToBackground = { to: 'background'; type: 'ended'; tabId: number }
  /** Asks for the tab's sound, and for the tab to be silent while its player skips about. */
  | { to: 'background'; type: 'capture'; tabId: number } | { to: 'background'; type: 'hush'; tabId: number; on: boolean };
export type CaptureReply = { streamId: string } | { error: string };

/** Page script to the hidden page. `playing` is null when the page gives no sign either way. */
export type FromPage = { type: 'live' }
  /** A song that can be read whole: is it known already? If not, its sound follows in pieces, as base64. `run` numbers unbroken stretches. */
  | { type: 'find'; key: string; title: string } | { type: 'piece'; key: string; title: string; run: number; data: string; last: boolean; whole: boolean }
  /** The metronome: clicks to come, and whether those planned before are off. `on` false puts it away. */
  | { type: 'clicks'; on: boolean; drop: boolean; clicks: Click[]; volume: number }
  | { type: 'hush'; on: boolean } | { type: 'media'; event: MediaEventName } | { type: 'playing'; value: boolean | null } | { type: 'transpose'; semitones: number } | { type: 'title'; text: string; sure: boolean } | { type: 'close' };
/**
 * What is known around the moment being heard. `events` is every chord, or null when none has changed since last time. Times are seconds since the start of this stretch of audio. Key, tempo and
 * time signature are those of the moment being heard.
 */
export interface News { type: 'news'; epoch: number; events: ChordEvent[] | null; beats: BeatInBar[]; knownUntil: number; key: KeyReading | null; bpm: number | null; meter: Meter | null; slow: boolean }
/** The analysis cannot run. The sound plays on. */
export interface Fault { type: 'fault'; epoch: number }
/** The second being heard at the wall-clock time `at`. */
export interface Clock { type: 'clock'; epoch: number; sec: number; at: number; running: boolean }
/** Hidden page to the page script. */
export type ToPage = { type: 'status'; status: Status } | Clock | News
  /** Answers to `find`, the reading's progress, and its end; `song` is null when it is not known or could not be read. */
  | { type: 'found'; key: string; song: WholeSong | null } | { type: 'share'; key: string; share: number } | { type: 'song'; key: string; song: WholeSong | null }
  /** How much later than the player the sound is now heard, because it is being transposed. */
  | { type: 'late'; sec: number };
