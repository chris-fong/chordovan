import type { ChordParts } from '../analysis/types.ts';
import type { MediaEventName } from './session.ts';

/** Playback delay on every site, in seconds. */
export const DELAY_S = 4;
export const PORT = 'chords';

export type Status = 'listening' | 'playing' | 'paused' | 'slow' | 'blocked' | 'off';

/** Background to the hidden page. */
export type ToOffscreen = { to: 'offscreen'; type: 'start'; streamId: string; tabId: number; epoch: number };
export type StartReply = { ok: true } | { ok: false; error: string };
/** Hidden page to the background: capture is over and the page can be closed. */
export type ToBackground = { to: 'background'; type: 'ended'; tabId: number };

/** Page script to the hidden page. `playing` is null when the page gives no sign either way. */
export type FromPage = { type: 'media'; event: MediaEventName } | { type: 'playing'; value: boolean | null };
/** Hidden page to the page script. */
export type ToPage =
  | { type: 'status'; status: Status }
  | { type: 'chord'; epoch: number; id: number; atSec: number; parts: ChordParts | null };   // null = N.C.
