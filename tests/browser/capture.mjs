// Browser check for Task 7: node tests/browser/capture.mjs   (build first)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SPY = `if (!self.__spy) { self.__spy = {}; const real = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...r) {
  const tap = (name) => { const a = this.context.createAnalyser(); a.fftSize = 16384; a.smoothingTimeConstant = 0; real.call(this, a); __spy[name] = a; };
  if (this instanceof MediaStreamAudioSourceNode) tap('in'); if (to instanceof AudioDestinationNode) tap('out'); return real.call(this, to, ...r); };
  self.__pitch = (name) => { const a = __spy[name]; if (!a) return null; const m = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(m); let k = 1; for (let i = 2; i < m.length - 1; i++) if (m[i] > m[k]) k = i;
    if (m[k] < -70) return 0; const d = 0.5 * (m[k-1] - m[k+1]) / (m[k-1] - 2 * m[k] + m[k+1]); return (k + d) * a.context.sampleRate / a.fftSize; }; }`;
/** 40 s of a tone that starts at 150 Hz and rises 20 Hz a second. */
function writeSweep(path) {
  const rate = 48000, n = rate * 40, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / rate; wav.writeInt16LE(Math.round(6500 * Math.sin(2 * Math.PI * (150 + 10 * t) * t)), 44 + i * 2); }
  writeFileSync(path, wav);
}
writeSweep(here('./page/sweep.wav'));
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };

const site = await serve(here('./page')), chrome = await launch(here('../../dist'));
try {
  await chrome.spyOnAudioPage(SPY);
  const page = await chrome.open(site.url), at = (js) => chrome.evaluate(page.session, js);
  const PANEL = '[...document.documentElement.children].find((e) => e.shadowRoot)?.shadowRoot.querySelector(".panel")', status = () => at(`${PANEL}?.dataset.status ?? null`);
  await at('a.play()'); await sleep(500);
  const t0 = Date.now(); await chrome.click(site.url);
  let audio = await chrome.audioPage();
  const pitch = async () => { const [i, o] = await chrome.evaluate(audio.session, '[__pitch("in"), __pitch("out")]'); return { i, o }; };     // the tone rises 20 Hz a second
  await sleep(2500);
  check('silent while filling', (await pitch()).o === 0, JSON.stringify(await pitch())); check('says listening', (await status()) === 'listening', await status());
  await sleep(3000 - Math.max(0, 0));
  let p = await pitch(); check('sound is 4 s late', Math.abs((p.i - p.o) / 20 - 4) < 0.1, `${((p.i - p.o) / 20).toFixed(3)} s`); check('says playing', (await status()) === 'playing', await status());

  await at('a.pause()'); await sleep(150); p = await pitch(); await sleep(400); const quiet = await pitch();
  check('pause is immediate', quiet.o === 0, `${quiet.o}`); check('says paused', (await status()) === 'paused', await status());
  await sleep(2000); const resumeAt = await at('a.currentTime'); await at('a.play()'); await sleep(1000); p = await pitch(); const now = await at('a.currentTime');
  const heard = (p.o - 150) / 20;
  check('resume continues where it stopped', Math.abs(now - 0.17 - heard - 4) < 0.25, `player ${now.toFixed(2)} s, heard ${heard.toFixed(2)} s`);

  await at('a.currentTime = 25'); await sleep(1500); check('skip: silent while refilling', (await pitch()).o === 0, `${(await pitch()).o}`); check('skip: says listening', (await status()) === 'listening', await status());
  await sleep(3500); p = await pitch(); check('skip: continues from the new place', (p.o - 150) / 20 > 24.9, `heard ${((p.o - 150) / 20).toFixed(2)} s`);

  await chrome.click(site.url); await sleep(800);
  const pages = async () => (await chrome.targets()).filter((t) => t.type !== 'tab' && t.url.endsWith('/offscreen.html')).length;
  check('second click stops', (await pages()) === 0, `${await pages()} audio pages`);
  await at('a.currentTime = 2'); await Promise.all([chrome.click(site.url), chrome.click(site.url), chrome.click(site.url)]); await sleep(2500);
  check('three quick clicks leave one copy', (await pages()) === 1, `${await pages()} audio pages`);
  const other = await chrome.open(site.url + '?second'); await chrome.evaluate(other.session, 'a.play()');
  await chrome.click(site.url + '?second'); await sleep(2000);
  check('another tab takes over', (await pages()) === 1 && (await status()) === null, `${await pages()} audio pages`);
  await chrome.send('Target.closeTarget', { targetId: other.targetId }); await sleep(1200);
  check('closing the tab ends capture', (await pages()) === 0, `${await pages()} audio pages`);
  await chrome.click(site.url); await sleep(1500); check('a new click starts cleanly', (await pages()) === 1, `${await pages()} audio pages`);
  await at('location.reload()'); await sleep(1500); check('leaving the page ends capture', (await pages()) === 0, `${await pages()} audio pages`);
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); }
process.exitCode = failed ? 1 : 0;
