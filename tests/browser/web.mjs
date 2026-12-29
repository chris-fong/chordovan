// The site, with a song file: node tests/browser/web.mjs <song> [folder for pictures]   (npm run build and build:web first)
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const [song, shots] = process.argv.slice(2), folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'web-')), site = fileURLToPath(new URL('../../site', import.meta.url));
cpSync(site, folder, { recursive: true }); copyFileSync(song, join(folder, `song${extname(song)}`));
let failed = 0; const check = (n, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${detail}`); if (!ok) failed++; };
const server = await serve(folder, { whole: true }), chrome = await launch(fileURLToPath(new URL('../../dist', import.meta.url)), ['--window-size=1280,900']);
try {
  const page = await chrome.open(server.url), at = (js) => chrome.evaluate(page.session, js);
  await chrome.send('Runtime.enable', {}, page.session); await chrome.send('Log.enable', {}, page.session);
  chrome.onEvent((m) => { if (m.sessionId !== page.session) return; if (m.method === 'Runtime.exceptionThrown') { failed++; console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description); } if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('CONSOLE', m.params.args.map((a) => a.value ?? a.description).join(' ')); if (m.method === 'Log.entryAdded') console.log('LOG', m.params.entry.text, m.params.entry.url ?? ''); });
  const picture = async (name) => { if (!shots) return; await sleep(350); const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.session); writeFileSync(join(shots, `web-${name}.png`), Buffer.from(data, 'base64')); };
  const size = (width, height) => chrome.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 760 }, page.session);
  const until = async (js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await at(js)) return Date.now() - t; await sleep(100); } return null; };
  const open = (file) => at(`(async () => { const b = await (await fetch('${file}')).blob(), d = new DataTransfer(); d.items.add(new File([b], ${JSON.stringify(basename(song))})); dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); return 1; })()`);
  const ready = `document.getElementById('song').dataset.state === 'ready'`, text = (id) => at(`document.getElementById('${id}').textContent`), chords = `[...document.querySelectorAll('.row .chord')].map((e) => e.getAttribute('aria-label')).join(' ')`;
  await size(1280, 900); await sleep(300); await picture('home');
  // links that are none, and links that need another tab
  const paste = (t) => at(`(document.getElementById('link').value = ${JSON.stringify(t)}, document.querySelector('#open button').click(), 1)`);
  await paste('hello there'); check('says when it is no link', /full link/.test(await text('problem')));
  await paste('https://open.spotify.com/track/1'); check('Spotify: explains how to share the tab', (await at('document.getElementById("share").open')) && /Spotify/.test(await text('share-title')), await text('share-why')); await picture('share'); await at('(document.getElementById("share-close").click(), 1)');

  await open(`song${extname(song)}`); await sleep(1500); await picture('reading');
  const first = await until(ready, 40_000); check('a dropped file is read', first !== null, `first look after ${((first + 1500) / 1000).toFixed(1)} s: ${await text('facts')}`); if (first === null) throw new Error('nothing to look at'); const once = await at(chords);
  const second = await until(`document.getElementById('status').textContent === ''`, 40_000); check('then corrected', second !== null, `${(second / 1000).toFixed(1)} s later, ${once.split(' ').length} chords, then ${(await at(chords)).split(' ').length}`);
  check('the chart holds the whole song', (await at(`document.querySelectorAll('.sheet .measure').length`)) > 10, `${await at(`document.querySelectorAll('.sheet .measure').length`)} bars, ${await text('paper-about')}`); await picture('song');
  if (process.env.CHART) writeFileSync(process.env.CHART, JSON.stringify(await at(`[...document.querySelectorAll('.row .chord')].map((e) => [+e.dataset.sec, e.getAttribute('aria-label')])`)));
  // playing, choosing, looping
  const time = () => at(`+document.querySelector('.timeline').ariaValueNow`), title = () => at(`document.querySelector('.play').title`);
  await at('(document.querySelector(".play").click(), 1)'); await sleep(1500); check('plays', (await title()) === 'Pause' && (await time()) >= 1);
  const goal = await at(`(() => { const e = [...document.querySelectorAll('.sheet .written:not(.again)')].at(-12); e.click(); return { sec: +e.dataset.sec, name: e.getAttribute('aria-label') }; })()`); await sleep(500);
  const on = await at(`({ sheet: document.querySelector('.sheet .written.on')?.getAttribute('aria-label'), now: document.querySelector('.row .now')?.getAttribute('aria-label') })`); check('a chord in the chart plays from there', Math.abs((await time()) - goal.sec) < 1.6 && on.now === goal.name && on.sheet === goal.name, JSON.stringify([goal, on])); await sleep(700);
  check('the line being heard is in view', await at(`(() => { const r = document.querySelector('.measure.on').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return r.top >= s.bottom - 1 && r.bottom <= innerHeight; })()`)); await picture('scrolled');
  await at('(document.querySelector(".looper").click(), 1)'); await sleep(200); check('a loop shows', await at(`!document.querySelector('.loop').hidden && document.querySelector('.loop').offsetWidth > 4`)); await picture('loop'); await at('(document.querySelector(".looper").click(), 1)');
  const k = await text('facts'); await at(`(document.querySelectorAll('.controls > .field')[1].querySelectorAll('.step')[1].click(), 1)`); await sleep(1500); check('transposing moves key and chords, and the song plays on', (await text('facts')) !== k && (await title()) === 'Pause', `${k} to ${await text('facts')}`); await at(`(document.querySelectorAll('.controls > .field')[1].querySelector('.amount').click(), 1)`);
  await at(`(document.querySelectorAll('.controls > .field')[0].querySelector('.step').click(), 1)`); check('slower', (await at(`document.querySelector('.controls .amount').textContent`)) === '95%'); await at(`(document.querySelector('.controls .amount').click(), 1)`);
  await at('(document.querySelector(".gear").click(), 1)'); await sleep(250); await picture('settings'); await at('(document.querySelector(".gear").click(), document.querySelector(".play").click(), scrollTo(0, 0), 1)');
  await at(`(navigator.clipboard.writeText = (t) => { self.__copied = t; return Promise.resolve(); }, document.getElementById('copy').click(), 1)`); check('copies as text', /\| /.test(await at('__copied')), (await at('__copied')).split('\n').slice(3, 5).join(' / '));
  if (shots) { const { data } = await chrome.send('Page.printToPDF', { printBackground: true }, page.session); writeFileSync(join(shots, 'web-print.pdf'), Buffer.from(data, 'base64')); }
  await size(390, 844); await sleep(400); check('nothing sticks out on a phone', await at('document.documentElement.scrollWidth <= 390'), await at('[...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > 391 && !e.closest(".row, .timeline") && getComputedStyle(e).visibility === "visible").slice(0, 6).map((e) => `${e.tagName}.${e.className}#${e.id} ${Math.round(e.getBoundingClientRect().right)}`).join(", ")')); await picture('phone-song'); await at('(document.getElementById("back").click(), 1)'); await sleep(400); check('nor on the first screen', await at('document.documentElement.scrollWidth <= 390')); await picture('phone-home');
  await size(1280, 900); await sleep(300); check('the song is in the list', (await at(`document.querySelectorAll('#songs li').length`)) === 1); await picture('home-songs');
  await at(`(document.querySelector('#songs .open').click(), 1)`); const again = await until(ready, 20_000); check('and opens again at once, with its sound', again !== null && again < 4000 && (await at(`document.getElementById('song').dataset.sound`)) === 'yes', `${again} ms`);
  await at('(history.back(), 1)'); await sleep(400); check('the browser\'s Back leads to the first screen', !(await at('document.getElementById("home").hidden')));
  await at(`(document.querySelector('#songs .away').click(), document.querySelector('#songs .away').click(), 1)`); await sleep(500); check('a song can be removed', (await at(`document.querySelectorAll('#songs li').length`)) === 0);
  // the demo
  await at('(document.getElementById("demo").click(), 1)'); await until(ready, 60_000); await until(`document.getElementById('status').textContent === ''`, 60_000); check('the demo song is read', (await at(ready)), `${await text('paper-about')}: ${await at(chords)}`); await picture('demo');
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); server.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
