// The site listening to another tab: node tests/browser/webTabs.mjs [folder for pictures]   (npm run build and build:web first)
import { copyFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const shots = process.argv[2], folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'tabs-')), here = (p) => fileURLToPath(new URL(p, import.meta.url)), TITLE = 'A tab with a song';
cpSync(here('../../site'), folder, { recursive: true }); copyFileSync(here('../../site/demo.mp3'), join(folder, 'song.mp3'));
writeFileSync(join(folder, 'tab.html'), `<!DOCTYPE html><meta charset="utf-8"><title>${TITLE}</title><audio id="a" src="song.mp3"></audio>`);
let failed = 0; const check = (n, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${detail}`); if (!ok) failed++; };
const server = await serve(folder, { whole: true }), chrome = await launch(here('../../dist'), ['--window-size=1280,900', `--auto-select-tab-capture-source-by-title=${TITLE}`]);
try {
  const tab = await chrome.open(`${server.url}tab.html`), page = await chrome.open(server.url), at = (js) => chrome.evaluate(page.session, js), text = (id) => at(`document.getElementById('${id}').textContent`);
  await chrome.send('Runtime.enable', {}, page.session); chrome.onEvent((m) => { if (m.sessionId === page.session && m.method === 'Runtime.exceptionThrown') { failed++; console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description); } });
  const picture = async (name) => { if (!shots) return; const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.session); writeFileSync(join(shots, `tabs-${name}.png`), Buffer.from(data, 'base64')); };
  await at(`(document.getElementById('link').value = 'https://open.spotify.com/track/1', document.querySelector('#open button').click(), 1)`); await sleep(300); await at(`(document.getElementById('share-go').click(), 1)`); await sleep(2500);
  check('the tab is shared', (await at(`document.getElementById('song').dataset.state`)) === 'live', `${await text('share-problem')} ${await text('status')}`);
  await chrome.evaluate(tab.session, 'a.play()'); const began = Date.now(), seen = []; let last = '';
  let looks = 0; while (Date.now() - began < 22_000) { if (process.env.LOG && looks++ % 60 === 0) console.log(await text('status'), await at('document.getElementById("song").dataset.state'), await chrome.evaluate(tab.session, 'a.currentTime + " " + a.paused + " " + document.title')); await sleep(50); const now = await at(`document.querySelector('.row .now')?.getAttribute('aria-label') ?? ''`); if (now && now !== last) { last = now; seen.push([((Date.now() - began) / 1000 - 4).toFixed(1), now]); } if (seen.length === 3) await picture('live'); }
  check('chords come in time with the sound, which is 4 s late', seen.length >= 6, seen.map(([t, c]) => `${t} ${c}`).join(', ')); check('key and tempo too', /BPM/.test(await text('facts')), await text('facts'));
  await at(`(document.querySelector('.stop').click(), 1)`); const t = Date.now(); while (Date.now() - t < 30_000 && (await text('status')) !== '') await sleep(100); await sleep(200);
  check('at the end the whole chart is there', (await at(`document.querySelectorAll('.sheet .written:not(.again)').length`)) >= 8, `${await text('paper-title')}: ${await at(`[...document.querySelectorAll('.sheet .written:not(.again)')].map((e) => e.getAttribute('aria-label')).join(' ')`)}`); check('without a play button, as there is no sound', await at(`getComputedStyle(document.querySelector('.play')).display === 'none'`)); await picture('chart');
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); server.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
