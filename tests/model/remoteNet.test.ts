import { expect, test } from 'vitest';
import { type NetPort, RemoteNet } from '../../src/model/remoteNet.ts';
import type { ModelFrames } from '../../src/model/models.ts';

const cqt = new Float32Array(252), answer = { frames: 1 } as ModelFrames;
class Port implements NetPort { sent: { type: string; id?: number }[] = []; onmessage: NetPort['onmessage'] = null; onerror: NetPort['onerror'] = null; postMessage(m: { type: string; id?: number }): void { this.sent.push(m); } }
const make = (limitMs?: number) => { const port = new Port(); return { port, net: new RemoteNet(port, 2, limitMs) }; };

test('asks its worker to load, then pairs answers with questions', async () => {
  const { port, net } = make(); expect(port.sent[0]).toEqual({ type: 'load', net: 2 });
  const a = net.run(cqt, 1), b = net.run(cqt, 1), other = { frames: 2 } as ModelFrames, [x, y] = port.sent.slice(1).map((m) => m.id!);
  port.onmessage!({ data: { id: y, out: other } }); port.onmessage!({ data: { id: x, out: answer } }); expect(await a).toBe(answer); expect(await b).toBe(other);
});
test('a run that fails is reported, and the next one can still work', async () => {
  const { port, net } = make(), a = net.run(cqt, 1); port.onmessage!({ data: { id: port.sent[1].id!, error: 'out of memory' } }); await expect(a).rejects.toThrow('out of memory');
  const b = net.run(cqt, 1); port.onmessage!({ data: { id: port.sent[2].id!, out: answer } }); expect(await b).toBe(answer);
});
test('a worker that dies fails everything it owed, and everything after', async () => {
  const { port, net } = make(), a = net.run(cqt, 1); port.onerror!({ message: 'crashed' }); await expect(a).rejects.toThrow('crashed'); await expect(net.run(cqt, 1)).rejects.toThrow('crashed');
});
test('no answer at all counts as a failure', async () => { const { net } = make(20); await expect(net.run(cqt, 1)).rejects.toThrow(/no answer/); });
