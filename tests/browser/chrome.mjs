// Drives a separate, temporary Chrome with the built extension loaded. Used by the browser checks.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.css': 'text/css' };

/** Unless `whole`, scripts may not load the sound, as on sites that keep it to themselves: the extension then follows live. */
export function serve(folder, { whole = false, port = 0 } = {}) {
  const server = createServer((q, a) => {
    const file = join(folder, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
    if (!file.startsWith(folder) || !existsSync(file)) { a.writeHead(404).end(); return; }
    if (!whole && q.headers['sec-fetch-dest'] === 'empty') { a.writeHead(403).end(); return; }
    const size = statSync(file).size, range = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), from = range ? +range[1] : 0, to = range?.[2] ? +range[2] : size - 1;
    a.writeHead(range ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(range && { 'content-range': `bytes ${from}-${to}/${size}` }) });
    createReadStream(file, { start: from, end: to }).pipe(a);
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

export async function launch(dist, args = [], headless = true) {
  const profile = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'chord-'));
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [...(headless ? ['--headless=new'] : ['--window-position=-3000,-3000', '--window-size=900,700']), '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--disable-audio-output', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  // On a Mac, clicking the Chrome icon can reach this hidden copy, and quitting then ends the test, not your own Chrome
  let closing = false;
  chrome.once('exit', (code, signal) => { if (!closing) { console.error(`TEST CHROME WAS CLOSED FROM OUTSIDE (exit ${code ?? signal}): someone quit Chrome, or it crashed. Not a finding about the extension until ruled out.`); process.exitCode = 1; } });
  let id = 0, buf = ''; const waiting = new Map(), listeners = [];
  chrome.stdio[4].on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (!m.id) { listeners.forEach((f) => f(m)); continue; }
      const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w?.[1](new Error(`${w[2]}: ${m.error.message}`)) : w?.[0](m.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, [ok, no, method]); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
  const evaluate = async (session, expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const targets = async () => (await send('Target.getTargets', { filter: [{}] })).targetInfos;
  const attach = async (test, tries = 50) => {
    for (let i = 0; i < tries; i++) { const t = (await targets()).find(test); if (t) return { ...t, session: (await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId }; await sleep(100); }
    throw new Error('target not found');
  };
  const { id: extension } = await send('Extensions.loadUnpacked', { path: dist });
  const open = async (url) => { const { targetId } = await send('Target.createTarget', { url }); const t = await attach((x) => x.targetId === targetId); await sleep(500); return t; };
  const click = async (url) => { const t = await attach((x) => x.type === 'tab' && x.url.startsWith(url)); await send('Extensions.triggerAction', { id: extension, targetId: t.targetId }); };
  // Runs `source` in every hidden audio page before its own scripts
  const spyOnAudioPage = async (source) => {
    listeners.push(async (m) => {
      if (m.method !== 'Target.attachedToTarget') return;
      const { sessionId, targetInfo, waitingForDebugger } = m.params;
      if (!waitingForDebugger) return;
      if (targetInfo.url.endsWith('/offscreen.html') || targetInfo.type === 'background_page' || targetInfo.type === 'other') { await send('Page.enable', {}, sessionId).catch(() => {}); await send('Page.addScriptToEvaluateOnNewDocument', { source }, sessionId).catch(() => {}); await send('Runtime.evaluate', { expression: source }, sessionId).catch(() => {}); }
      await send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
    });
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'tab', exclude: true }, { type: 'page', exclude: true }, { type: 'browser_ui', exclude: true }, {}] });
  };
  const audioPage = () => attach((t) => t.url === `chrome-extension://${extension}/offscreen.html`);
  const worker = () => attach((t) => t.type === 'service_worker' && t.url.includes(extension));
  const close = async () => { closing = true; if (chrome.exitCode === null && chrome.signalCode === null) { chrome.kill(); await new Promise((r) => chrome.once('exit', r)); } rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  return { send, evaluate, targets, attach, open, click, spyOnAudioPage, audioPage, worker, close, extension, onEvent: (f) => listeners.push(f) };
}
