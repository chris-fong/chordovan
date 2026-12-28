/** Between the panel's script and the one that sits next to YouTube's player. Both live in the page, so nothing private goes through here. */
export type ToTap = { to: 'chord-tap'; type: 'look' } | { to: 'chord-tap'; type: 'read'; key: string };
/** `playing` is the song in the player now; null while there is none, or an advert is on. */
export type FromTap = { from: 'chord-tap' } & (
  | { type: 'song'; key: string | null; title: string; length: number; advert: boolean }
  | { type: 'share'; key: string; share: number }
  | { type: 'sound'; key: string; length: number; runs: Uint8Array[] }
  | { type: 'failed'; key: string; why: string });
