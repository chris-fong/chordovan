import { expect, test } from 'vitest';
import { withLimit } from '../../src/extension/timeLimit.ts';

test('passes a prompt answer through', async () => expect(await withLimit(Promise.resolve(5), 50, 'starting')).toBe(5));
test('passes a failure through', async () => { await expect(withLimit(Promise.reject(new Error('refused')), 50, 'starting')).rejects.toThrow('refused'); });
test('gives up when nothing happens', async () => { await expect(withLimit(new Promise(() => {}), 20, 'starting')).rejects.toThrow('starting took too long'); });
