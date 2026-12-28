// Plays a song through the finished extension and takes pictures. node tests/browser/live.mjs <song file> <start s> <output folder> [seconds] [chart]
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const [song, start, out, seconds = '20', view] = process.argv.slice(2), folder = mkdtempSync(join(out, 'site-')), name = `song${extname(song)}`;
copyFileSync(song, join(folder, name));
writeFileSync(join(folder, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>Song</title><body style="margin:0;background:#0f0f0f"><audio id="a" src="${name}"></audio>`);
const site = await serve(folder), chrome = await launch(fileURLToPath(new URL('../../dist', import.meta.url)), ['--window-size=1000,560', '--force-device-scale-factor=2']);
try {
  const page = await chrome.open(site.url), at = (js) => chrome.evaluate(page.session, js), logs = [];
  chrome.onEvent((m) => { if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
  await chrome.send('Runtime.enable', {}, page.session);
  await at(`a.currentTime = ${start}; a.play()`); await chrome.click(site.url); await sleep(1500);
  const audio = await chrome.audioPage(); await chrome.send('Runtime.enable', {}, audio.session);
  const box = (js) => at(`(() => { const r = [...document.documentElement.children].find((e) => e.shadowRoot)?.shadowRoot; return r ? (${js}) : null; })()`);
  if (view) await box(`(r.querySelectorAll('.view button')[1].click(), 1)`);
  let last = '';
  const began = Date.now(), shots = [0.45, 0.75, 1].map((f) => f * seconds * 1000);
  while (Date.now() - began < seconds * 1000) {
    const now = await box(`JSON.stringify([r.querySelector('.panel').dataset.status, r.querySelector('.key').textContent, r.querySelector('.bpm').textContent, r.querySelector('.meter').textContent, [...r.querySelectorAll('.chord')].map((c) => c.getAttribute('aria-label') ?? '-').join('  '), r.querySelector('.status').textContent])`);
    const heard = +start + (await at('a.currentTime')) - start - 4;
    if (now !== last) { console.log(`${Math.floor(heard / 60)}:${(heard % 60).toFixed(1).padStart(4, '0')}`, now); last = now; }
    if (shots.length && Date.now() - began > shots[0] - 400) { shots.shift(); const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1000, height: 240, scale: 1 } }, page.session); writeFileSync(join(out, `live${view ? '-chart' : ''}-${3 - shots.length}.png`), Buffer.from(data, 'base64')); }
    await sleep(120);
  }
  if (logs.length) console.log('PAGE ERRORS', logs);
} finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
