// Checks the panel's layout, motion and dragging in a real browser: node tests/browser/panel.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launch, serve, sleep } from './chrome.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), folder = mkdtempSync(join(process.env.PROFILE_ROOT ?? tmpdir(), 'panel-')), shots = process.argv[2];
await build({ configFile: false, logLevel: 'error', publicDir: false, build: { outDir: folder, emptyOutDir: false, minify: false, lib: { entry: here('./panelPage.ts'), formats: ['iife'], name: 'p', fileName: () => 'p.js' } } });
// page rules that would wreck a careless panel
writeFileSync(join(folder, 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><title>Panel</title><style>div,section,span,button{font:30px cursive!important;color:lime!important;margin:20px!important;display:block!important}[popover]{display:none!important;opacity:0!important}</style><body style="height:3000px"><div id="v" style="width:300px;height:200px">video</div><script src="p.js"></script>');
let failed = 0; const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
const site = await serve(folder), chrome = await launch(here('../../dist'), ['--window-size=1000,800']);
try {
  const page = await chrome.open(site.url), at = (js) => chrome.evaluate(page.session, js);
  const mouse = (type, x, y, extra = {}) => chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra }, page.session);
  await at('loadFont()'); check('chord font loads', await at('document.fonts.check(\'700 20px "Chord Panel Charis"\')'));
  for (const [view, beats, every, plain] of [['now', 4, 2], ['chart', 4, 2], ['chart', 7, 1, true], ['chart', 4, 0.375, true], ['chart', 7, 0.5]]) {
    const r = await at(`(() => { const p = make('${view}', ${beats}, ${every}, ${!!plain}), box = p.root.querySelector('.panel'), bad = []; let least = 99;
      for (let s = 0.1; s < 20; s += 0.37) { p.draw(s); for (const e of box.querySelectorAll('.chord, .measure, .top, .info')) if (e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1 && !(${view === 'chart' && !plain && every < 1} && getComputedStyle(e).overflowX === 'hidden')) bad.push(e.className + ' ' + e.textContent + ' ' + (e.scrollWidth - e.clientWidth)); for (const e of box.querySelectorAll('.chord, .written')) if (e.offsetParent !== null && e.textContent) least = Math.min(least, parseFloat(getComputedStyle(e).fontSize)); }
      const o = [box.offsetWidth, box.offsetHeight, bad.slice(0, 3), least, getComputedStyle(box).display, getComputedStyle(box.querySelector('.key')).fontSize]; self.last?.panel.unmount(); self.last = p; return o; })()`);
    check(`${view}, ${beats} beats, a chord every ${every} s: fits`, r[0] === 480 && r[1] === 196 && r[2].length === 0 && r[3] >= 10, JSON.stringify(r)); await sleep(250);
    if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 480, y: 0, width: 520, height: 240, scale: 2 } }, page.session); writeFileSync(join(shots, `panel-${view}-${beats}-${every}.png`), Buffer.from(data, 'base64')); }
  }
  // whatever the panel says must stand clear of the bars above it, and inside the panel
  for (const [status, view] of [['paused', 'chart'], ['slow', 'chart'], ['paused', 'now'], ['reading', 'now'], ['advert', 'now'], ['refresh', 'now']]) {
    const r = await at(`(() => { self.last?.panel.unmount(); const p = self.last = make('${view}', 4, 2, true); p.panel.setStatus('${status}', 'Test'); p.panel.progress(0.6); p.draw(9); const q = (c) => p.root.querySelector(c).getBoundingClientRect(), b = q('.panel'), s = q('.status'), bars = [...p.root.querySelectorAll('.measure')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().bottom); return { text: p.root.querySelector('.status').textContent, gap: bars.length ? s.top - Math.max(...bars) : null, under: b.bottom - s.bottom, right: b.right - s.right }; })()`);
    check(`${status}, ${view}: the text has room`, (r.gap === null || r.gap >= 3) && (!r.text || (r.under >= 6 && r.right >= 8)), JSON.stringify(r)); await sleep(350);
    if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 480, y: 0, width: 520, height: 240, scale: 2 } }, page.session); writeFileSync(join(shots, `panel-${status}-${view}.png`), Buffer.from(data, 'base64')); }
  }
  const box = () => at('(() => { const r = last.root.querySelector(".panel").getBoundingClientRect(); return [r.x, r.y]; })()');
  await at('(last.panel.unmount(), last = make("now", 4, 2), 1)'); await sleep(400);
  check('a chord change starts no animation', (await at('(last.draw(2.1), last.root.querySelector(".now").getAnimations().length + last.root.querySelector(".row").getAnimations({ subtree: true }).length)')) === 0);
  check('chords are not read out, status is', await at('!last.root.querySelector(".now").closest("[aria-live],[role=status]") && last.root.querySelector(".status").getAttribute("role") === "status"'));
  const [x0, y0] = await box(); check('opens in the top right corner', Math.abs(x0 + 480 + 16 - (await at('innerWidth'))) < 1 && y0 === 16, `${x0}, ${y0}`);
  await mouse('mousePressed', x0 + 200, y0 + 100); for (let i = 1; i <= 10; i++) { await mouse('mouseMoved', x0 + 200 - i * 20, y0 + 100 + i * 15); }
  await sleep(40); const [x1, y1] = await box(); check('follows the pointer exactly', Math.abs(x1 - (x0 - 200)) < 1 && Math.abs(y1 - (y0 + 150)) < 1, `${x1 - x0}, ${y1 - y0}`);
  await sleep(150); await mouse('mouseReleased', x0, y0 + 250); await sleep(500); const [x2, y2] = await box(); check('put down gently, it stays', Math.abs(x2 - x1) < 1 && Math.abs(y2 - y1) < 1, `${x2 - x1}, ${y2 - y1}`);
  await mouse('mousePressed', x2 + 200, y2 + 100); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', x2 + 200 + i * 40, y2 + 100); await mouse('mouseReleased', x2 + 440, y2 + 100); await sleep(60);
  const [xa] = await box(); await mouse('mousePressed', xa + 100, y2 + 100); await sleep(120); const [xb] = await box(); await sleep(120); const [xc] = await box(); check('a flick carries on, and can be caught', xa > x2 + 235 && Math.abs(xb - xc) < 1, `flicked to ${xa.toFixed(0)}, held at ${xc.toFixed(0)}`);
  await mouse('mouseReleased', xa + 100, y2 + 100); await sleep(700);
  await mouse('mousePressed', xc + 100, y2 + 100); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', xc + 100 + i * 60, y2 + 100 - i * 60); await mouse('mouseReleased', xc + 580, y2 - 380); await sleep(1100);
  const [xe, ye] = await box(), w = await at('innerWidth'); check('thrown out, it comes to rest inside', xe >= 16 && xe + 480 <= w - 15 && ye >= 15.9, `${xe.toFixed(0)}, ${ye.toFixed(0)}`);
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 420, deviceScaleFactor: 1, mobile: false }, page.session); await sleep(900);
  const [xf, yf] = await box(); check('a smaller window pulls it in', xf >= 16 && xf + 480 <= 625 && yf + 196 <= 405, `${xf.toFixed(0)}, ${yf.toFixed(0)}`);
  await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, page.session);
  await mouse('mousePressed', xf + 100, yf + 100); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', xf + 100 - i * 5, yf + 100 + i * 5); await mouse('mouseReleased', xf + 75, yf + 125);
  const r1 = await box(); await sleep(50); const r2 = await box(); check('reduced motion: no spring', r1[0] === r2[0] && r1[1] === r2[1], `${r1} ${r2}`);
  await at('(document.getElementById("v").requestFullscreen(), 1)').catch(() => {}); await sleep(500);
  const full = await at('(() => { const r = last.root.querySelector(".panel").getBoundingClientRect(), e = document.elementFromPoint(r.x + 200, r.y + 100); return [!!document.fullscreenElement, e === last.root.host, e?.id || e?.tagName, r.x, r.y, innerWidth, innerHeight, last.root.host.matches(":popover-open")]; })()');
  check('stays on top in full screen', full[0] && full[1], JSON.stringify(full));
  await at('(document.exitFullscreen(), 1)'); await sleep(400); check('and comes back out', await at('last.root.host.parentNode === document.documentElement && last.root.host.matches(":popover-open")'));
  await at('(last.root.querySelectorAll("button").forEach((b) => b.click()), 1)'); check('every button answers', JSON.stringify(await at('last.log.filter((x) => typeof x !== "object")')) === '[-1,0,1,"now","chart","close"]', JSON.stringify(await at('last.log.filter((x) => typeof x !== "object")')));
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
