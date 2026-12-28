// Runs the extension on a looping song and reports trouble: node tests/browser/soak.mjs <song> <minutes>
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const [song, minutes = '30'] = process.argv.slice(2), folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'soak-')), name = `song${extname(song)}`;
copyFileSync(song, join(folder, name)); writeFileSync(join(folder, 'index.html'), `<!DOCTYPE html><title>Soak</title><audio id="a" loop src="${name}"></audio>`);
// notes every callback of the audio thread that produced exact silence while music was due
const SPY = `if (!self.__spy) { self.__spy = { quiet: 0, reads: 0 }; const real = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...r) { if (to instanceof AudioDestinationNode) { const a = this.context.createAnalyser(); a.fftSize = 8192; real.call(this, a); __spy.out = a; __spy.context = this.context; const d = new Float32Array(8192); setInterval(() => { a.getFloatTimeDomainData(d); __spy.reads++; let run = 0, most = 0; for (const v of d) { run = v === 0 ? run + 1 : 0; if (run > most) most = run; } if (most > 64) __spy.quiet++; }, 150); } return real.call(this, to, ...r); }; }`;
const site = await serve(folder), chrome = await launch(process.env.DIST ?? fileURLToPath(new URL('../../dist', import.meta.url)));
const started = Date.now(), clock = () => ((Date.now() - started) / 1000).toFixed(0) + ' s';
chrome.onEvent((m) => { if (/targetDestroyed|targetCrashed|detachedFromTarget|exceptionThrown/.test(m.method)) console.log(clock(), m.method, JSON.stringify(m.params).slice(0, 260)); });
let page, audio;
try {
  await chrome.spyOnAudioPage(SPY); await chrome.send('Target.setDiscoverTargets', { discover: true, filter: [{}] });
  page = await chrome.open(site.url); const at = (js) => chrome.evaluate(page.session, js); await at('a.currentTime = 80; a.play()'); await chrome.click(site.url);
  audio = await chrome.audioPage(); console.log('page', page.targetId.slice(0, 8), page.session.slice(0, 8), 'audio', audio.targetId.slice(0, 8), audio.session.slice(0, 8)); await sleep(8000); await chrome.evaluate(audio.session, '(__spy.quiet = 0, __spy.reads = 0)');
  const seen = {}, began = Date.now(), panel = '[...document.documentElement.children].find((e) => e.shadowRoot)?.shadowRoot.querySelector(".panel")'; let next = began + 60000;
  while (Date.now() - began < minutes * 60000) {
    const s = await at(`${panel}?.dataset.status ?? "gone"`); seen[s] = (seen[s] ?? 0) + 1; await sleep(500);
    if (Date.now() > next) { next += 60000; const m = await chrome.evaluate(audio.session, 'JSON.stringify([__spy.quiet, __spy.reads, __spy.context.playbackStats?.underrunEvents ?? null, Math.round(performance.memory?.usedJSHeapSize / 1e6)])'); console.log(`${Math.round((Date.now() - began) / 60000)} min  [reads with a gap, reads, underruns, MB] ${m}  status ${JSON.stringify(seen)}`); }
  }
} catch (e) {
  process.exitCode = 1;
  console.log(clock(), 'STOPPED', e.message, 'still there:', (await chrome.targets().catch(() => [])).filter((t) => t.url.startsWith(site.url) || t.url.includes(chrome.extension)).map((t) => `${t.type} ${t.targetId.slice(0, 8)} ${t.url.split('/').at(-1)}`));
  for (const [name, t] of [['page', page], ['audio', audio]]) if (t) console.log(name, await chrome.evaluate(t.session, '1').then(() => 'answers', (x) => x.message));
} finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
