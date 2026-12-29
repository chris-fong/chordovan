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
const STATE = `(() => { const p = ${PANEL}, t = (c) => p?.querySelector(c)?.textContent ?? '', n = p?.querySelector('.now'); return { t: +a.currentTime.toFixed(2), paused: a.paused, status: p?.dataset.status, said: t('.status'), share: p?.querySelector('.wait i')?.style.transform, key: t('.key'), bpm: t('.bpm'), meter: t('.meter'), now: t('.now'), next: n?.nextSibling?.textContent ?? '', after: n?.nextSibling?.nextSibling?.textContent ?? '' }; })()`;
const SPY = `if (!self.__clicks) { self.__clicks = []; const { start, stop } = AudioBufferSourceNode.prototype; AudioBufferSourceNode.prototype.start = function (t = 0) { this.__c = { wall: Date.now() + (t - this.context.currentTime + (this.context.outputLatency || this.context.baseLatency || 0)) * 1000, len: this.buffer.length, on: true, first: this.buffer.getChannelData(0).reduce((n, v, i, x) => n + (i > 0 && i < 300 && v * x[i - 1] < 0), 0) }; __clicks.push(this.__c); return start.call(this, t); }; AudioBufferSourceNode.prototype.stop = function (...a) { this.__c.on = false; return stop.apply(this, a); }; }`;
try {
  await chrome.spyOnAudioPage(SPY);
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
  // metronome: each click has to be heard on a beat of the song, 0.375 s apart at 160, the first of each bar higher
  const audio = await chrome.audioPage(), sounded = () => chrome.evaluate(audio.session, '__clicks.filter((c) => c.on && c.wall < Date.now())');
  await at('(a.currentTime = 100, 1)'); await sleep(400); await at(`(${PANEL}.querySelector('.metronome').click(), 1)`); await sleep(4000);
  const clock = await at('(async () => { const o = []; for (let i = 0; i < 40; i++) { o.push(a.currentTime - Date.now() / 1000); await new Promise((r) => setTimeout(r, 10)); } return o.sort((x, y) => x - y)[20]; })()');
  const ticks = (await sounded()).map((c) => ({ sec: c.wall / 1000 + clock, first: c.first })), high = Math.max(...ticks.map((c) => c.first)), gaps = ticks.slice(1).map((c, i) => c.sec - ticks[i].sec), off = ticks.map((c) => { const p = (c.sec - 1.775) / 0.375; return (p - Math.round(p)) * 375; }).sort((x, y) => x - y);
  check('the metronome clicks once a beat, evenly', ticks.length >= 10 && gaps.every((g) => Math.abs(g - 0.375) < 0.045), `${ticks.length} clicks, ${(1000 * Math.min(...gaps)).toFixed(0)} to ${(1000 * Math.max(...gaps)).toFixed(0)} ms apart`);
  check('and on the beat', Math.abs(off[off.length >> 1]) < 30, `${off[off.length >> 1].toFixed(0)} ms from the grid`); check('beat 1 is the higher one', ticks.every((c) => (c.first === high) === (((Math.round((c.sec - 1.775) / 0.375) % 4) + 4) % 4 === 0)));
  await at('(a.pause(), 1)'); await sleep(150); const stopped = (await sounded()).length; await sleep(900); check('no clicks while paused', (await sounded()).length - stopped === 0); await at('a.play()'); await sleep(900); check('and they come back', (await sounded()).length > stopped);
  await at(`(${PANEL}.querySelector('.metronome').click(), 1)`); await sleep(100); const off1 = (await sounded()).length; await sleep(900); check('turned off, it is quiet', (await sounded()).length === off1);
  // choosing a chord: the song goes there and carries on; paused, it waits there, and a count-in ends on it
  const press = async (js) => { const [x, y] = await at(`(() => { const e = ${js}, r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ['mousePressed', 'mouseReleased']) await chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }, page.session); };
  await at('(a.currentTime = 60, a.play(), 1)'); await sleep(300); const goal = await at(`(() => { const e = ${PANEL}.querySelector('.now').nextSibling.nextSibling; return { sec: +e.dataset.sec, name: e.textContent }; })()`); await press(`${PANEL}.querySelector('.now').nextSibling.nextSibling`); await sleep(120); const there = await state();
  check('a click on a chord of the ribbon plays from it', !there.paused && there.t >= goal.sec && there.t < goal.sec + 0.4 && there.now === goal.name, `${goal.name} at ${goal.sec.toFixed(2)}, now ${there.now} at ${there.t}`);
  await at(`(a.pause(), [...${PANEL}.querySelectorAll('.view button')][1].click(), 1)`); await sleep(200); const cell = await at(`(() => { const c = ${PANEL}.querySelector('.chart').getBoundingClientRect(), e = [...${PANEL}.querySelectorAll('.beat')].filter((b) => { const r = b.getBoundingClientRect(); return r.top >= c.top && r.bottom <= c.bottom + 1; })[6]; self.__cell = e; return +e.dataset.sec; })()`); await press('self.__cell'); await sleep(200); const still = await state();
  check('a beat in the chart too, and a paused song stays paused', still.paused && Math.abs(still.t - cell) < 0.05, `${cell.toFixed(2)} ${still.t}`); check('the chart holds the whole song', (await at(`${PANEL}.querySelectorAll('.measure').length`)) > 140);
  await at(`([...${PANEL}.querySelectorAll('.view button')][0].click(), 1)`);
  // the player rounds its position, often to just before the chord that was asked for
  await at('(a.pause(), a.currentTime = 60, 1)'); await sleep(300); const wrong = []; for (let i = 0; i < 12; i++) { const to = await at(`${PANEL}.querySelector('.now').nextSibling.getAttribute('aria-label')`); await press(`${PANEL}.querySelector('.now').nextSibling`); await sleep(150); const on = await at(`${PANEL}.querySelector('.now').getAttribute('aria-label')`); if (on !== to) wrong.push(`${to} shows ${on}`); }
  check('while paused, the chord that was clicked is the one that shows', wrong.length === 0, `${wrong.length} of 12 wrong ${wrong.join(', ')}`);
  // the settings: numbers, detail, and a bar counted in
  const row = (name) => `[...${PANEL}.querySelectorAll('.setting')].find((e) => e.textContent.startsWith('${name}'))`;
  await at('(a.pause(), a.currentTime = 215, 1)'); await sleep(300); const plain = (await state()).now; await at(`(${row('Detailed')}.click(), 1)`); await sleep(100); const rich = (await state()).now; await at(`(${row('Number')}.click(), 1)`); await sleep(100); const numbered = (await state()).now;
  check('chords are simple at first, then detailed, then numbers in the new key', plain === 'G♯m' && rich === 'G♯m7' && numbered === '6m7', `${plain} ${rich} ${numbered}`); await at(`(${row('Detailed')}.click(), ${row('Number')}.click(), 1)`);
  await at(`(${row('Metronome')}.click(), [1, 2, 3, 4].forEach(() => ${row('Count-in')}.querySelectorAll('button')[1].click()), 1)`); await at('(a.currentTime = 100.9, 1)'); await sleep(300); const from = Date.now(), old = (await chrome.evaluate(audio.session, '__clicks.length')); await at('a.play().catch(() => {})'); await sleep(500);
  const waits = await state(); check('started, it counts first', waits.paused && waits.status === 'counting' && waits.said === 'Counting in...', JSON.stringify(waits)); await sleep(3600);
  const clock2 = await at('(async () => { const o = []; for (let i = 0; i < 40; i++) { o.push(a.currentTime - Date.now() / 1000); await new Promise((r) => setTimeout(r, 10)); } return o.sort((x, y) => x - y)[20]; })()'), heard = (await chrome.evaluate(audio.session, `__clicks.slice(${old}).filter((c) => c.on && c.wall < Date.now())`)).map((c) => ({ sec: c.wall / 1000 + clock2, first: c.first })), steps = heard.slice(1).map((c, i) => Math.round(1000 * (c.sec - heard[i].sec)));
  const begun = 1.775 + 66 * 1.5; check('four clicks, then the song on beat 1, without a stumble', heard.length > 8 && heard.slice(0, 4).map((c) => c.first === high).join() === 'true,false,false,false' && Math.abs(heard[4].sec - begun) < 0.06 && steps.every((g) => Math.abs(g - 375) < 70), `song from ${heard[4]?.sec.toFixed(2)} (bar at ${begun}), steps ${steps.slice(0, 8).join(' ')}`);
  await at('(a.pause(), 1)'); await sleep(200); await at('(a.play().catch(() => {}), 1)'); await sleep(400); await at('(a.play().catch(() => {}), 1)'); await sleep(200); check('pressing play again skips the count', !(await state()).paused); await at(`(${row('Metronome')}.click(), 1)`);
  await at('a.pause()'); await sleep(250); check('says paused', (await state()).status === 'paused'); await at('a.play()'); await sleep(250); check('and playing again, at once', (await state()).status === 'playing');
  await at(`${PANEL}.querySelectorAll('.step')[1].click()`); await sleep(1500); const up = await state(); check('transposing captures the tab and keeps the chords', up.status === 'playing' && up.key !== s.key && (await chrome.evaluate((await chrome.worker()).session, 'chrome.tabCapture.getCapturedTabs().then((t) => t.filter((q) => q.status === "active").length)')) === 1, up.key);
  await at(`${PANEL}.querySelector('.amount').click()`); await sleep(600); check('back at 0 the tab has its own sound', (await chrome.evaluate((await chrome.worker()).session, 'chrome.tabCapture.getCapturedTabs().then((t) => t.filter((q) => q.status === "active").length)')) === 0);
  await chrome.send('Target.closeTarget', { targetId: page.targetId }); await sleep(1500);
  page = await chrome.open(site.url); await at('a.play()'); await sleep(300); const t1 = Date.now(); await chrome.click(site.url); do { await sleep(50); s = await state(); } while ((s.status !== 'playing' || !s.next) && Date.now() - t1 < 20_000);
  check('a song read before is there at once', Date.now() - t1 < 2500 && !!s.next, `${Date.now() - t1} ms`);
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
