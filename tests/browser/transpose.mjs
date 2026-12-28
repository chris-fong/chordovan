// Checks live transpose on real sound: node tests/browser/transpose.mjs   (build first)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const NOTES = [220, 277.18, 329.63];          // A, C#, E
const folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'tone-')), rate = 48000, n = rate * 60, wav = Buffer.alloc(44 + n * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round([110, ...NOTES].reduce((a, f) => { for (let h = 1; h <= 6; h++) a += (3600 / h ** 1.3) * Math.sin((2 * Math.PI * f * h * i) / rate + h); return a; }, 0)), 44 + i * 2);        // with harmonics and a bass, as instruments have
writeFileSync(join(folder, 'tone.wav'), wav); writeFileSync(join(folder, 'index.html'), '<!DOCTYPE html><title>Tone</title><audio id="a" src="tone.wav"></audio>');
const SPY = `if (!self.__spy) { self.__spy = {}; const real = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...r) {
  if (to instanceof AudioDestinationNode) { const a = this.context.createAnalyser(); a.fftSize = 32768; a.smoothingTimeConstant = 0; real.call(this, a); __spy.out = a; } return real.call(this, to, ...r); };
  self.__level = () => { const a = __spy.out, d = new Float32Array(4096); a.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length); };
  self.__peaks = (wanted) => { const a = __spy.out, m = new Float32Array(a.frequencyBinCount), hz = a.context.sampleRate / a.fftSize; a.getFloatFrequencyData(m); return wanted.map((f) => { let k = Math.round(f / hz); for (let i = Math.floor(f * 0.98 / hz); i <= f * 1.02 / hz; i++) if (m[i] > m[k]) k = i;
    const d = 0.5 * (m[k-1] - m[k+1]) / (m[k-1] - 2 * m[k] + m[k+1]); return [(k + d) * hz, m[k]]; }); }; }`;
let failed = 0; const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
const site = await serve(folder), chrome = await launch(fileURLToPath(new URL('../../dist', import.meta.url)));
try {
  await chrome.spyOnAudioPage(SPY);
  const page = await chrome.open(site.url), at = (js) => chrome.evaluate(page.session, js);
  await at('a.play()'); await chrome.click(site.url); const audio = await chrome.audioPage(); await sleep(6500);
  const out = (js) => chrome.evaluate(audio.session, js), press = (i, times = 1) => at(`(() => { const r = [...document.documentElement.children].find((e) => e.shadowRoot).shadowRoot; for (let k = 0; k < ${times}; k++) r.querySelectorAll('.transpose button')[${i}].click(); return [r.querySelector('.amount').textContent, r.querySelector('.now').getAttribute('aria-label')]; })()`);
  const dry = await out('__level()'); let now = 0;
  check('sound is playing', dry > 0.05, dry.toFixed(3));
  for (const to of [2, -5, 12, -12, 0]) {
    const [amount] = await press(to > now ? 2 : 0, Math.abs(to - now)); now = to;
    let quiet = Infinity; for (let k = 0; k < 12; k++) { await sleep(60); quiet = Math.min(quiet, await out('__level()')); }
    await sleep(700);
    const wanted = NOTES.map((f) => f * 2 ** (to / 12)), reads = []; for (let k = 0; k < 6; k++) { reads.push(await out(`__peaks(${JSON.stringify(wanted)})`)); await sleep(250); }
    const peaks = reads[0], cents = wanted.map((f, i) => reads.reduce((a, r) => a + 1200 * Math.log2(r[i][0] / f) / reads.length, 0)), level = 20 * Math.log10((await out('__level()')) / dry), spread = Math.max(...peaks.map((p) => p[1])) - Math.min(...peaks.map((p) => p[1]));
    check(`${amount.padStart(3)}: all three notes move together`, cents.every((c) => Math.abs(c) < (to === -12 ? 26 : 8)) && spread < 8, `${cents.map((c) => c.toFixed(1)).join(', ')} cents, notes within ${spread.toFixed(1)} dB`);
    check(`${amount.padStart(3)}: same loudness, no gap`, Math.abs(level) < 1.5 && quiet > dry * 0.35, `${level.toFixed(2)} dB, quietest moment ${(quiet / dry).toFixed(2)}`);
  }
  await sleep(500); const names = [];
  for (const [i, times] of [[2, 3], [0, 4], [1, 1]]) { await press(i, times); await sleep(150); names.push((await press(1, 0)).join(' ')); }
  check('chord names follow', names.join(' | ') === '+3 C | \u22121 Ab | 0 A' || names.join(' | ') === '+3 C | \u22121 G# | 0 A', names.join(' | '));
  const [top] = await press(2, 20); check('stops at an octave', top === '+12', top);
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
