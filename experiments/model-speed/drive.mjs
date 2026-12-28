// Runs the benchmark in a separate, temporary Chrome profile. Usage: node drive.mjs '<json array of configs>' [cpuSlowdown]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const configs = JSON.parse(process.argv[2]), slowdown = Number(process.argv[3] ?? 1);
const profile = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'speed-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, buf = ''; const waiting = new Map();
chrome.stdio[4].on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    const w = waiting.get(m.id); if (!w) continue;
    waiting.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  waiting.set(++id, [ok, no]); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
const evaluate = async (session, expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const { id: ext } = await send('Extensions.loadUnpacked', { path: import.meta.dirname });
  const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${ext}/control.html#manual` });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { await sleep(100); ready = await evaluate(sessionId, 'typeof self.runOne === "function"').catch(() => false); }
  if (!ready) throw new Error('control page did not load');
  for (const c of configs) {
    if (slowdown > 1) await evaluate(sessionId, 'self.beforeRun = () => new Promise((r) => { self.release = r; }); 1');
    const result = evaluate(sessionId, `self.runOne(${JSON.stringify(c)})`);
    if (slowdown > 1) {
      let t; for (let i = 0; i < 50 && !t; i++) { await sleep(100); t = (await send('Target.getTargets', { filter: [{}] })).targetInfos.find((x) => x.url.endsWith('/offscreen.html')); }
      if (!t) throw new Error('offscreen page not found');
      const o = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      await send('Emulation.setCPUThrottlingRate', { rate: slowdown }, o.sessionId);
      await evaluate(sessionId, 'self.release(); 1');
    }
    console.log(JSON.stringify({ slowdown, ...(await result) }));
  }
} catch (e) { console.error('FAILED', e.message); process.exitCode = 1; }
finally {
  chrome.kill(); await new Promise((r) => chrome.once('exit', r));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
