// Plays a song, closes it, plays it again: node tests/browser/replay.mjs <song> [second song]   (build first)
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const [song, other] = process.argv.slice(2), folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'replay-'));
const name = (f, n) => `${n}${extname(f)}`; copyFileSync(song, join(folder, name(song, 'one'))); if (other) copyFileSync(other, join(folder, name(other, 'two')));
writeFileSync(join(folder, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>(3) One song</title><audio id="a" src="${name(song, 'one')}"></audio>`);
let failed = 0; const check = (n, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${detail}`); if (!ok) failed++; };
const site = await serve(folder), chrome = await launch(fileURLToPath(new URL('../../dist', import.meta.url)), ['--window-size=1000,560']);
const PANEL = '[...document.documentElement.children].find((e) => e.shadowRoot)?.shadowRoot.querySelector(".panel")';
const STATE = `(() => { const p = ${PANEL}, t = (c) => p?.querySelector(c)?.textContent ?? '', n = p?.querySelector('.now'); return { t: a.currentTime, status: p?.dataset.status, key: t('.key'), bpm: t('.bpm'), meter: t('.meter'), now: t('.now'), next: n?.nextSibling?.textContent ?? '', after: n?.nextSibling?.nextSibling?.textContent ?? '', bars: p?.querySelectorAll('.measure').length, blanks: [...(p?.querySelectorAll('.measure') ?? [])].slice(-1)[0]?.textContent }; })()`;
async function listen(from, seconds, view) {
  const page = await chrome.open(site.url), at = (js) => chrome.evaluate(page.session, js); await at(`a.currentTime = ${from}; a.play()`); await sleep(300); await chrome.click(site.url);
  const seen = []; for (let i = 0; i < seconds * 2; i++) { await sleep(500); seen.push(await at(STATE)); }
  return { page, at, seen, close: async () => { await chrome.send('Target.closeTarget', { targetId: page.targetId }); await sleep(1800); } };
}
try {
  const first = await listen(150, 62); const live = first.seen.find((s) => s.status === 'playing'); await first.close();
  const again = await listen(158, 14), start = again.seen.filter((s) => s.status === 'playing').slice(1);      // the very first look can fall between two frames
  console.log('first listen, first sight:', JSON.stringify(live)); console.log('replay, first sight:      ', JSON.stringify(start[0]));
  check('the replay knows key, tempo and time signature from its first sound', !!start[0]?.key && !!start[0].bpm && !!start[0].meter && !live.meter, `${start[0]?.key} ${start[0]?.bpm} ${start[0]?.meter}`);
  check('and the next two chords, all the time', start.every((s) => s.next && s.after), `${start.filter((s) => s.next && s.after).length} of ${start.length}`);
  check('the tempo and signature never change', new Set(start.map((s) => s.bpm + s.meter)).size === 1, [...new Set(start.map((s) => s.bpm + ' ' + s.meter))].join(', '));
  await again.at('a.currentTime = 185'); await sleep(7000); const skipped = await again.at(STATE); check('after a skip it finds its place', skipped.status === 'playing' && !!skipped.meter && !!skipped.after, JSON.stringify(skipped));
  if (other) { await again.at(`(a.src = '${name(other, 'two')}', a.currentTime = 100, a.play())`); await sleep(9000); const two = await again.at(STATE); check('another song is not taken for it', two.status === 'playing' && !(two.next && two.after && two.key === start[0].key && two.bpm === start[0].bpm), JSON.stringify(two)); }
  await again.close();
  const list = await chrome.open(`chrome-extension://${chrome.extension}/options.html`), rows = () => chrome.evaluate(list.session, '[...document.querySelectorAll("li")].map((l) => l.innerText.replace(/\\n/g, " | "))'); await sleep(500);
  const saved = await rows(); check('one song is saved, under its name', saved.length === 1 && saved[0].startsWith('One song'), JSON.stringify(saved));
  await chrome.evaluate(list.session, 'document.querySelector("li button").click()'); await sleep(200); const asked = await rows(); await chrome.evaluate(list.session, 'document.querySelector("li button").click()'); await sleep(500); check('deleting asks first, then deletes', /Delete\?/.test(asked[0]) && /No songs yet/.test((await rows())[0]), JSON.stringify(await rows()));
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
