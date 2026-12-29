// The site with the extension beside it, on the real YouTube: node tests/browser/webYoutube.mjs <id of a video that may be shown elsewhere> [folder for pictures]
// First: OUT=dist-test EXTRA_SITES=http://127.0.0.1:8765 node tools/build.mjs, and npm run build:web
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const [id, shots] = process.argv.slice(2), here = (p) => fileURLToPath(new URL(p, import.meta.url)), without = process.env.WITHOUT === '1';
let failed = 0; const check = (n, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${detail}`); if (!ok) failed++; };
const server = await serve(here('../../site'), { whole: true, port: without ? 0 : 8765 }), chrome = await launch(here(without ? '../../dist' : '../../dist-test'), ['--window-size=1280,900']);
try {
  const page = await chrome.open(server.url), at = (js) => chrome.evaluate(page.session, js), text = (e) => at(`document.getElementById('${e}').textContent`);
  await chrome.send('Runtime.enable', {}, page.session); chrome.onEvent((m) => { if (m.sessionId !== page.session) return; if (m.method === 'Runtime.exceptionThrown') { failed++; console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description); } if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('CONSOLE', m.params.args.map((a) => a.value ?? a.description).join(' ')); });
  const picture = async (name) => { if (!shots) return; const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.session); writeFileSync(join(shots, `youtube-${name}.png`), Buffer.from(data, 'base64')); };
  await at(`(document.getElementById('link').value = 'https://youtu.be/${id}', document.querySelector('#open button').click(), 1)`);
  const t = Date.now(), said = []; let state = ''; while (Date.now() - t < 30_000) { await sleep(100); const s = (await text('status')).replace(/ \d+%/, ''); if (s && s !== said.at(-1)?.[1]) said.push([((Date.now() - t) / 1000).toFixed(1), s]); state = await at(`document.getElementById('song').dataset.state`); if (state === 'ready' || (await at('document.getElementById("share").open'))) break; }
  console.log(said.map((s) => s.join(' ')).join(', ')); await picture(without ? 'without' : 'read');
  if (without) check('without the extension it asks to share the tab', await at('document.getElementById("share").open'), await text('share-why'));
  else {
    check('the song is read whole', state === 'ready', `${((Date.now() - t) / 1000).toFixed(1)} s, ${await text('title')}, ${await text('facts')}`); if (state !== 'ready') throw new Error(await text('share-why'));
    await sleep(500); await at('(document.querySelector(".play").click(), 1)'); await sleep(3500); const a = await at(`+document.querySelector('.timeline').ariaValueNow`); check('and plays in YouTube\'s player', a >= 1, `at ${a} s`);
    if (!(await at(`document.querySelectorAll('.sheet .written:not(.again)').length`))) console.log('no chords in this video, so none to choose'); else {
    const goal = await at(`(() => { const e = [...document.querySelectorAll('.sheet .written:not(.again)')].slice(0, 41).at(-1); e.click(); return +e.dataset.sec; })()`); await sleep(2500); check('a chord in the chart plays from there', Math.abs((await at(`+document.querySelector('.timeline').ariaValueNow`)) - goal) < 4, `${goal.toFixed(1)}: ${await at(`document.querySelector('.timeline').ariaValueNow`)}`); await picture('plays'); }
  }
} catch (e) { console.error('ERROR', e.message); failed++; } finally { await chrome.close(); server.close(); }
process.exitCode = failed ? 1 : 0;
