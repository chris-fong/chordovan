// A song read from end to end before it plays: node tests/browser/whole.mjs <song>   (build first)
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const song = process.argv[2], folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'whole-')), file = `song${extname(song)}`; copyFileSync(song, join(folder, file));
writeFileSync(join(folder, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>A whole song</title><audio id="a" src="${file}"></audio>`);
let failed = 0; const check = (n, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${detail}`); if (!ok) failed++; };
const site = await serve(folder, { whole: true }), chrome = await launch(fileURLToPath(new URL('../../dist', import.meta.url)), ['--window-size=1000,560']);
const PANEL = '[...document.documentElement.children].find((e) => e.shadowRoot)?.shadowRoot.querySelector(".panel")';
const STATE = `(() => { const p = ${PANEL}, t = (c) => p?.querySelector(c)?.textContent ?? ''; return { t: +a.currentTime.toFixed(2), paused: a.paused, status: p?.dataset.status, said: t('.status'), share: p?.querySelector('.wait i')?.style.transform, key: t('.key'), bpm: t('.bpm'), meter: t('.meter'), now: t('.now'), next: t('.next'), after: t('.after') }; })()`;
try {
  let page = await chrome.open(site.url); const at = (js) => chrome.evaluate(page.session, js), state = () => at(STATE);
  chrome.onEvent((m) => { if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description); });
  await at('a.currentTime = 60; a.play()'); await sleep(400); const t0 = Date.now(); await chrome.click(site.url);
  const seen = []; let s; do { await sleep(100); s = await state(); if (JSON.stringify(s) !== JSON.stringify(seen.at(-1))) seen.push(s); } while (s.status !== 'playing' && Date.now() - t0 < 60_000);
  console.log(`read in ${((Date.now() - t0) / 1000).toFixed(1)} s`); const during = seen.filter((q) => q.status === 'reading');
  check('it says that it is reading, and the player rests', during.length > 3 && during.at(-1).paused && during.at(-1).said === 'Analyzing...', JSON.stringify(during.at(-1)));
  check('then it goes on from where it was', s.status === 'playing' && !s.paused && Math.abs(s.t - 60.4) < 1.5, JSON.stringify(s));
  await sleep(300); s = await state(); check('everything is there from the first sound', !!s.key && !!s.bpm && !!s.meter && !!s.now && !!s.next && !!s.after, JSON.stringify(s));
  check('nothing holds the sound back: the tab is not captured', !(await at('0')) && (await chrome.evaluate((await chrome.worker()).session, 'chrome.tabCapture.getCapturedTabs().then((t) => t.filter((q) => q.status === "active").length)')) === 0);
  const facts = []; for (const t of [0, 30, 90, 150, 200, 215]) { await at(`a.currentTime = ${t}`); await sleep(250); const q = await state(); facts.push(`${t} s: ${q.key} ${q.bpm} ${q.meter} ${q.now}`); if (q.status !== 'playing') check(`playing right after a skip to ${t}`, false, q.status); } console.log(facts.join('\n'));
  await at('a.pause()'); await sleep(250); check('says paused', (await state()).status === 'paused'); await at('a.play()'); await sleep(250); check('and playing again, at once', (await state()).status === 'playing');
  await at(`${PANEL}.querySelectorAll('.step')[1].click()`); await sleep(1500); const up = await state(); check('transposing captures the tab and keeps the chords', up.status === 'playing' && up.key !== s.key && (await chrome.evaluate((await chrome.worker()).session, 'chrome.tabCapture.getCapturedTabs().then((t) => t.filter((q) => q.status === "active").length)')) === 1, up.key);
  await at(`${PANEL}.querySelector('.amount').click()`); await sleep(600); check('back at 0 the tab has its own sound', (await chrome.evaluate((await chrome.worker()).session, 'chrome.tabCapture.getCapturedTabs().then((t) => t.filter((q) => q.status === "active").length)')) === 0);
  await chrome.send('Target.closeTarget', { targetId: page.targetId }); await sleep(1500);
  page = await chrome.open(site.url); await at('a.play()'); await sleep(300); const t1 = Date.now(); await chrome.click(site.url); do { await sleep(50); s = await state(); } while (s.status !== 'playing' && Date.now() - t1 < 20_000);
  check('a song read before is there at once', Date.now() - t1 < 2500 && !!s.next, `${Date.now() - t1} ms`);
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
