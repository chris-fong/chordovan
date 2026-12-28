// What happens when things go wrong, in a real browser: node tests/browser/faults.mjs   (build first)
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './chrome.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'faults-'));
function wav(path, seconds, f) {
  const rate = 48000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * f(i / rate)), 44 + i * 2);
  writeFileSync(path, b);
}
wav(join(folder, 'tone.wav'), 40, (t) => Math.sin(2 * Math.PI * 440 * t)); wav(join(folder, 'silent.wav'), 40, () => 0);
for (const n of ['tone', 'silent']) writeFileSync(join(folder, `${n}.html`), `<!DOCTYPE html><meta charset="utf-8"><title>${n}</title><p>${n}</p><audio id="a" src="${n}.wav"></audio>`);
const bare = join(folder, 'dist'); cpSync(here('../../dist'), bare, { recursive: true }); for (const f of readdirSync(join(bare, 'models'))) if (f.endsWith('.onnx')) rmSync(join(bare, 'models', f));
let failed = 0; const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
const PANELS = '[...document.documentElement.children].filter((e) => e.shadowRoot).map((e) => e.shadowRoot.querySelector(".panel"))', SPY = 'if (!self.__spy) { self.__spy = 1; const real = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...r) { if (to instanceof AudioDestinationNode) { const a = self.__out = this.context.createAnalyser(); a.fftSize = 2048; real.call(this, a); } return real.call(this, to, ...r); }; }';
const loud = 'Math.max(...(() => { const x = new Float32Array(2048); __out.getFloatTimeDomainData(x); return x; })().map(Math.abs))';
const site = await serve(folder);

async function missingNetworks() {
  const chrome = await launch(bare);
  try {
    await chrome.spyOnAudioPage(SPY); const url = site.url + 'tone.html', page = await chrome.open(url), at = (js) => chrome.evaluate(page.session, js);
    await at('a.play()'); await sleep(400); await chrome.click(url); const audio = await chrome.audioPage(); await sleep(8000);
    const [status, text] = await at(`(() => { const p = ${PANELS}[0]; return [p?.dataset.status, p?.querySelector(".now").textContent]; })()`);
    check('networks missing: says so', status === 'failed' && /sound carries on/.test(text), `${status}: ${text}`); check('networks missing: the sound carries on', (await chrome.evaluate(audio.session, loud)) > 0.05);
    check('sound runs at 48 kHz whatever the device', (await chrome.evaluate(audio.session, '__out.context.sampleRate')) === 48000);
  } finally { await chrome.close(); }
}
async function silentSite() {
  const chrome = await launch(here('../../dist'));
  try {
    const url = site.url + 'silent.html', page = await chrome.open(url), at = (js) => chrome.evaluate(page.session, js), state = () => at(`${PANELS}.map((p) => p.dataset.status)`);
    await at('a.play()'); await sleep(400); await chrome.click(url); await sleep(14_000);
    check('only silence: says it cannot capture', JSON.stringify(await state()) === '["blocked"]', JSON.stringify(await state()));
    await chrome.click(url); await sleep(2500); check('a second click leaves one panel', (await state()).length === 1 && (await state())[0] === 'listening', JSON.stringify(await state()));
  } finally { await chrome.close(); }
}
async function spaceBar() {
  const chrome = await launch(here('../../dist'));
  try {
    const url = site.url + 'tone.html', page = await chrome.open(url), at = (js) => chrome.evaluate(page.session, js);
    await at('(self.keys = [], addEventListener("keydown", (e) => keys.push(e.target.tagName)), a.play())'); await sleep(400); await chrome.click(url); await sleep(6000);
    const plus = '(() => { const r = [...' + PANELS + '[0].querySelectorAll(".step")][1].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()', [x, y] = await at(plus), amount = () => at(`${PANELS}[0].querySelector(".amount").textContent`);
    for (const type of ['mousePressed', 'mouseReleased']) await chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }, page.session);
    await sleep(100); const first = await amount();
    for (const type of ['keyDown', 'keyUp']) await chrome.send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: type === 'keyDown' ? ' ' : undefined }, page.session);
    await sleep(100); check('the space bar still belongs to the page after a click', first === '+1' && (await amount()) === '+1' && (await at('keys[0]')) === 'BODY', `${first} then ${await amount()}, key went to ${await at('keys[0]')}`);
  } finally { await chrome.close(); }
}
for (const r of await Promise.allSettled([missingNetworks(), silentSite(), spaceBar()])) if (r.status === 'rejected') { console.error('ERROR', r.reason); failed++; }
site.close(); rmSync(folder, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
