import { expect, test } from 'vitest';
import { PausedSound } from '../../src/audio/pausedSound.ts';

const blocks = (p: PausedSound, seconds: number, amp: number) => { let woke = -1; const b = new Float32Array(128); for (let i = 0; i < (seconds * 48000) / 128; i++) { b.fill(i % 2 ? amp : -amp); if (p.hear(b) && woke < 0) woke = (i * 128) / 48000; } return woke; };
test('sound that keeps coming while paused means something is playing', () => { const at = blocks(new PausedSound(48000), 2, 0.05); expect(at).toBeGreaterThan(0.45); expect(at).toBeLessThan(0.6); });
test('the tail of a fade-out does not', () => { const p = new PausedSound(48000); expect(blocks(p, 0.35, 0.05)).toBe(-1); expect(blocks(p, 5, 0)).toBe(-1); });
test('short sounds with silence between do not add up', () => { const p = new PausedSound(48000); for (let i = 0; i < 20; i++) { expect(blocks(p, 0.2, 0.05)).toBe(-1); expect(blocks(p, 0.5, 0)).toBe(-1); } });
