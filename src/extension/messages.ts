import type { ChordEvent } from '../analysis/engine.ts';
import type { KeyReading } from '../analysis/keyTracker.ts';
import type { BeatInBar, Meter } from '../analysis/rhythm.ts';
import type { MediaEventName } from './session.ts';

/** Playback delay on every site, in seconds. */
export const DELAY_S = 4;
export const PORT = 'chords';

export type Status = 'listening' | 'playing' | 'paused' | 'slow' | 'blocked' | 'failed' | 'off';

/** Background to the hidden page. */
export type ToOffscreen = { to: 'offscreen'; type: 'start'; streamId: string; tabId: number; epoch: number };
export type StartReply = { ok: true } | { ok: false; error: string };
/** Hidden page to the background: capture is over and the page can be closed. */
export type ToBackground = { to: 'background'; type: 'ended'; tabId: number };

/** Page script to the hidden page. `playing` is null when the page gives no sign either way. */
export type FromPage = { type: 'media'; event: MediaEventName } | { type: 'playing'; value: boolean | null } | { type: 'transpose'; semitones: number } | { type: 'title'; text: string; sure: boolean } | { type: 'close' };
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
export type ToPage = { type: 'status'; status: Status } | Clock | News;
