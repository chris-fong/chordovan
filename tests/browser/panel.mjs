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
      for (let s = 0.1; s < 20; s += 0.37) { p.draw(s); for (const e of box.querySelectorAll('.now, .measure, .top, .info')) if (e.offsetParent !== null && (e.classList.contains('now') ? e.offsetWidth > 296 : e.scrollWidth > e.clientWidth + 1) && !(${view === 'chart' && !plain && every < 1} && getComputedStyle(e).overflowX === 'hidden')) bad.push(e.className + ' ' + e.textContent + ' ' + (e.scrollWidth - e.clientWidth)); for (const e of box.querySelectorAll('.chord, .written')) if (e.offsetParent !== null && e.textContent) least = Math.min(least, parseFloat(getComputedStyle(e).fontSize)); }
      const o = [box.offsetWidth, box.offsetHeight, bad.slice(0, 3), least, getComputedStyle(box).display, getComputedStyle(box.querySelector('.key')).fontSize]; self.last?.panel.unmount(); self.last = p; return o; })()`);
    check(`${view}, ${beats} beats, a chord every ${every} s: fits`, r[0] === 512 && r[1] === 196 && r[2].length === 0 && r[3] >= 10, JSON.stringify(r)); await sleep(250);
    if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 460, y: 0, width: 540, height: 240, scale: 2 } }, page.session); writeFileSync(join(shots, `panel-${view}-${beats}-${every}.png`), Buffer.from(data, 'base64')); }
  }
  // whatever the panel says must stand clear of the bars above it, and inside the panel
  for (const [status, view] of [['paused', 'chart'], ['slow', 'chart'], ['paused', 'now'], ['reading', 'now'], ['advert', 'now'], ['refresh', 'now']]) {
    const r = await at(`(() => { self.last?.panel.unmount(); const p = self.last = make('${view}', 4, 2, true); p.panel.setStatus('${status}', 'Test'); p.panel.progress(0.6); p.draw(9); const q = (c) => p.root.querySelector(c).getBoundingClientRect(), b = q('.panel'), s = q('.status'), bars = [...p.root.querySelectorAll('.measure')].filter((e) => e.offsetParent).slice(0, 1).map(() => p.root.querySelector('.chart').getBoundingClientRect().bottom); return { text: p.root.querySelector('.status').textContent, gap: bars.length ? s.top - Math.max(...bars) : null, under: b.bottom - s.bottom, right: b.right - s.right }; })()`);
    check(`${status}, ${view}: the text has room`, (r.gap === null || r.gap >= 3) && (!r.text || (r.under >= 6 && r.right >= 8)), JSON.stringify(r)); await sleep(350);
    if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 460, y: 0, width: 540, height: 240, scale: 2 } }, page.session); writeFileSync(join(shots, `panel-${status}-${view}.png`), Buffer.from(data, 'base64')); }
  }
  await at('(last.panel.unmount(), last = make("now", 4, 2), last.root.querySelector(".metronome").click(), last.draw(8.1), 1)'); await sleep(300);
  const hang = async (s) => at(`(last.draw(${s}), last.root.querySelector('.needle').style.transform)`), a1 = await hang(8), a2 = await hang(8.25), a3 = await hang(8.5); check('the needle is at one end on a beat, upright between, at the other end on the next', a1 === 'rotate(24deg)' && /rotate\(-?0deg\)/.test(a2) && a3 === 'rotate(-24deg)', `${a1} ${a2} ${a3}`);
  check('and nothing eases it', (await at('last.root.querySelector(".needle").getAnimations().length')) === 0);
  if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 460, y: 0, width: 540, height: 240, scale: 2 } }, page.session); writeFileSync(join(shots, 'panel-metronome.png'), Buffer.from(data, 'base64')); }
  await at('(last.root.querySelector(".metronome").click(), 1)');
  // the ribbon and the chart: every chord is there, scrolling looks around, a click chooses
  const show = async (view, every = 1) => { await at(`(self.last?.panel.unmount(), last = make('${view}', 4, ${every}, true), 1)`); await at('new Promise((r) => { let n = 0; self.now = 10.2; const f = () => { last.draw(self.now); if (self.run) self.now += self.run; self.loop = requestAnimationFrame(f); if (++n === 5) r(1); }; cancelAnimationFrame(self.loop ?? 0); self.run = 0; f(); })'); await sleep(700); };
  const q = (js) => at(`(() => { const r = last.root, p = r.querySelector('.panel').getBoundingClientRect(), row = r.querySelector('.row'), chart = r.querySelector('.chart'), n = r.querySelector('.now'), on = r.querySelector('.written.on'); return ${js}; })()`);
  await show('now'); const spot = await q("({ x: n.getBoundingClientRect().x - p.x, text: n.getAttribute('aria-label'), count: row.children.length, next: n.nextSibling.getBoundingClientRect().right < p.right })");
  await at('(self.now = 11.2, 1)'); await sleep(60); const spot2 = await q("({ x: n.getBoundingClientRect().x - p.x, text: n.getAttribute('aria-label') })");
  check('the ribbon holds every chord, the current one always in one place, the next in view', spot.count > 40 && spot.next && Math.abs(spot.x - spot2.x) < 1.5 && spot.text !== spot2.text, JSON.stringify([spot, spot2]));
  const wheel = (x, y, dx, dy) => chrome.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy }, page.session), scroll = () => q('[row.scrollLeft, chart.scrollTop]');
  const [px, py] = await q('[p.x, p.y]'), page0 = await at('scrollY'), s0 = (await scroll())[0]; await wheel(px + 250, py + 90, 0, 300); await sleep(150); const s1 = (await scroll())[0]; await wheel(px + 250, py + 90, 200, 0); await sleep(150); const s2 = (await scroll())[0];
  check('a wheel or a swipe scrolls it sideways, and not the page', s1 - s0 > 250 && s2 - s1 > 150 && (await at('scrollY')) === page0, `${s0.toFixed(0)} ${s1.toFixed(0)} ${s2.toFixed(0)}`);
  const left = () => q("[...row.children].find((e) => e.getBoundingClientRect().x > p.x + 120).getBoundingClientRect().x"), l0 = await left(); await at('(self.now = 13.2, 1)'); await sleep(80); check('while looking around, a new chord does not move what is seen', Math.abs((await left()) - l0) < 1.5);
  const want = await q("(() => { const e = [...row.children].find((e) => e.getBoundingClientRect().x > p.x + 150), b = e.getBoundingClientRect(); return { sec: e.dataset.sec, x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()");
  await mouse('mousePressed', want.x, want.y); await mouse('mouseReleased', want.x, want.y); await sleep(40); check('a click on a chord goes to its moment', (await at("last.log.findLast((x) => typeof x === 'string')")) === `seek ${want.sec}`); await at(`(self.now = ${want.sec} + 0.01, 1)`); await sleep(40); const mid = (await scroll())[0]; await sleep(700); const rest = await q("n.getBoundingClientRect().x - p.x"); check('and the ribbon glides to it', Math.abs(rest - spot.x) < 1.5 && Math.abs((await scroll())[0] - mid) > 1, `${mid.toFixed(0)} to ${(await scroll())[0].toFixed(0)}`);
  await mouse('mousePressed', want.x, want.y); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', want.x - 8 * i, want.y + 8 * i); await sleep(120); await mouse('mouseReleased', want.x - 40, want.y + 40); await sleep(300); check('dragging from a chord moves the panel and chooses nothing', (await at("last.log.filter((x) => typeof x === 'string').length")) === 1 && Math.abs((await q('p.x')) - px + 40) < 2, `${(await q('p.x')) - px}`);
  await show('chart', 2); const [cx, cy] = await q('[p.x, p.y]'), rows = await q("({ all: r.querySelectorAll('.measure').length, seen: chart.clientHeight, on: on?.textContent })"), c0 = (await scroll())[1]; await at('(self.now = 14.2, 1)'); await sleep(50); const c1 = (await scroll())[1]; await sleep(600); const c2 = (await scroll())[1];
  check('the chart holds every bar and glides on by a line', rows.all === 30 && rows.seen === 120 && c2 - c0 === 42 && c1 > c0 && c1 < c2, `${JSON.stringify(rows)} ${c0} ${c1.toFixed(1)} ${c2}`);
  await wheel(cx + 250, cy + 100, 0, 200); await sleep(200); const c3 = (await scroll())[1]; await at('(self.now = 18.2, 1)'); await sleep(200); check('scrolling it up and down stays where the user puts it', c3 - c2 > 150 && (await scroll())[1] === c3 && (await at('scrollY')) === page0, `${c2} ${c3}`);
  const dot = await q("(() => { const top = chart.getBoundingClientRect().top, e = [...r.querySelectorAll('.beat')].find((e) => e.getBoundingClientRect().top >= top && e.textContent === '\u00b7'), b = e.getBoundingClientRect(); return { sec: e.dataset.sec, x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()"); await mouse('mousePressed', dot.x, dot.y); await mouse('mouseReleased', dot.x, dot.y); await sleep(40); check('a dot is a beat to start from', (await at("last.log.findLast((x) => typeof x === 'string')")) === `seek ${dot.sec}`, dot.sec);
  await wheel(cx + 250, cy + 100, 0, 200); await sleep(4300); check('a few seconds later the chart is back with the song', Math.abs((await scroll())[1] - (await q('on.closest(".measure").offsetTop'))) <= 43); await at('(cancelAnimationFrame(self.loop), 1)');
  // the settings card
  await at('(last.panel.unmount(), last = make("chart", 4, 2, true), last.draw(9), last.root.querySelector(".gear").click(), 1)'); await sleep(60); const growing = await at('getComputedStyle(last.root.querySelector(".settings")).scale'); await sleep(300);
  const card = () => at(`(() => { const p = last.root.querySelector('.panel').getBoundingClientRect(), c = last.root.querySelector('.settings'), r = c.getBoundingClientRect(), s = getComputedStyle(c); return { below: r.top - p.bottom, right: p.right - r.right, h: r.height, w: r.width, open: s.visibility === 'visible' && s.opacity === '1', inert: c.inert, wide: [...c.querySelectorAll('.setting')].some((e) => e.scrollWidth > e.clientWidth + 1) }; })()`), open = await card();
  check('the gear opens the card under the panel', open.open && !open.inert && Math.abs(open.below - 8) < 1 && Math.abs(open.right) < 1 && !open.wide && open.h < 250 && +growing > 0.96 && +growing <= 1, `${JSON.stringify(open)} at 60 ms: ${growing}`);
  if (shots) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 460, y: 0, width: 540, height: 480, scale: 2 } }, page.session); writeFileSync(join(shots, 'panel-settings.png'), Buffer.from(data, 'base64')); }
  const grab = await at('(() => { const r = last.root.querySelector(".volume").getBoundingClientRect(); return [r.x, r.y + r.height / 2, r.width]; })()'), was = await at('last.root.querySelector(".panel").getBoundingClientRect().x');
  await mouse('mousePressed', grab[0] + grab[2] * 0.6, grab[1]); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', grab[0] + grab[2] * (0.6 - i * 0.08), grab[1]); await mouse('mouseReleased', grab[0] + grab[2] * 0.2, grab[1]); await sleep(60);
  const vol = +(await at('last.root.querySelector(".volume").value')); check('the volume slider slides, and does not drag the panel', vol > 12 && vol < 30 && (await at('last.root.querySelector(".panel").getBoundingClientRect().x')) === was, `${vol}`);
  await mouse('mousePressed', 60, 300); await mouse('mouseReleased', 60, 300); await sleep(200); check('a click elsewhere closes it', !(await card()).open && (await card()).inert);
  await at('(last.root.querySelector(".gear").click(), 1)'); await sleep(250); await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }, page.session); await sleep(200); check('so does Escape', !(await card()).open);
  await at('(last.panel.unmount(), last = make("now", 4, 2), 1)'); await sleep(200);
  const box = () => at('(() => { const r = last.root.querySelector(".panel").getBoundingClientRect(); return [r.x, r.y]; })()');
  await at('(last.panel.unmount(), last = make("now", 4, 2), 1)'); await sleep(400);
  check('a chord change starts no animation', (await at('(last.draw(2.1), last.root.querySelector(".now").getAnimations().length + last.root.querySelector(".row").getAnimations({ subtree: true }).length)')) === 0);
  check('chords are not read out, status is', await at('!last.root.querySelector(".now").closest("[aria-live],[role=status]") && last.root.querySelector(".status").getAttribute("role") === "status"'));
  const [x0, y0] = await box(); check('opens in the top right corner', Math.abs(x0 + 512 + 16 - (await at('innerWidth'))) < 1 && y0 === 16, `${x0}, ${y0}`);
  await mouse('mousePressed', x0 + 200, y0 + 100); for (let i = 1; i <= 10; i++) { await mouse('mouseMoved', x0 + 200 - i * 20, y0 + 100 + i * 15); }
  await sleep(40); const [x1, y1] = await box(); check('follows the pointer exactly', Math.abs(x1 - (x0 - 200)) < 1 && Math.abs(y1 - (y0 + 150)) < 1, `${x1 - x0}, ${y1 - y0}`);
  await sleep(150); await mouse('mouseReleased', x0, y0 + 250); await sleep(500); const [x2, y2] = await box(); check('put down gently, it stays', Math.abs(x2 - x1) < 1 && Math.abs(y2 - y1) < 1, `${x2 - x1}, ${y2 - y1}`);
  await mouse('mousePressed', x2 + 200, y2 + 100); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', x2 + 200 + i * 40, y2 + 100); await mouse('mouseReleased', x2 + 440, y2 + 100); await sleep(60);
  const [xa] = await box(); await mouse('mousePressed', xa + 100, y2 + 100); await sleep(120); const [xb] = await box(); await sleep(120); const [xc] = await box(); check('a flick carries on, and can be caught', xa > x2 + 235 && Math.abs(xb - xc) < 1, `flicked to ${xa.toFixed(0)}, held at ${xc.toFixed(0)}`);
  await mouse('mouseReleased', xa + 100, y2 + 100); await sleep(700);
  await mouse('mousePressed', xc + 100, y2 + 100); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', xc + 100 + i * 60, y2 + 100 - i * 60); await mouse('mouseReleased', xc + 580, y2 - 380); await sleep(1100);
  const [xe, ye] = await box(), w = await at('innerWidth'); check('thrown out, it comes to rest inside', xe >= 16 && xe + 512 <= w - 15 && ye >= 15.9, `${xe.toFixed(0)}, ${ye.toFixed(0)}`);
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 420, deviceScaleFactor: 1, mobile: false }, page.session); await sleep(900);
  const [xf, yf] = await box(); check('a smaller window pulls it in', xf >= 16 && xf + 512 <= 625 && yf + 196 <= 405, `${xf.toFixed(0)}, ${yf.toFixed(0)}`);
  await mouse('mousePressed', xf + 200, yf + 100); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', xf + 200, yf + 100 + i * 40); await sleep(150); await mouse('mouseReleased', xf + 200, yf + 340); await sleep(700);
  await at('(last.root.querySelector(".gear").click(), 1)'); await sleep(250); const high = await card(); check('near the bottom the card opens upwards', high.open && high.below < -196, `${high.below.toFixed(0)}`); await at('(last.root.querySelector(".gear").click(), 1)'); await sleep(200);
  await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, page.session);
  await mouse('mousePressed', xf + 100, yf + 100); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', xf + 100 - i * 5, yf + 100 + i * 5); await mouse('mouseReleased', xf + 75, yf + 125);
  const r1 = await box(); await sleep(50); const r2 = await box(); check('reduced motion: no spring', r1[0] === r2[0] && r1[1] === r2[1], `${r1} ${r2}`);
  await at('(document.getElementById("v").requestFullscreen(), 1)').catch(() => {}); await sleep(500);
  const full = await at('(() => { const r = last.root.querySelector(".panel").getBoundingClientRect(), e = document.elementFromPoint(r.x + 200, r.y + 100); return [!!document.fullscreenElement, e === last.root.host, e?.id || e?.tagName, r.x, r.y, innerWidth, innerHeight, last.root.host.matches(":popover-open")]; })()');
  check('stays on top in full screen', full[0] && full[1], JSON.stringify(full));
  await at('(document.exitFullscreen(), 1)'); await sleep(400); check('and comes back out', await at('last.root.host.parentNode === document.documentElement && last.root.host.matches(":popover-open")'));
  await at('(last.root.querySelectorAll("button").forEach((b) => b.click()), 1)'); check('every button answers', JSON.stringify(await at('last.log.filter((x) => typeof x !== "object")')) === '[-1,0,1,"100 0 0.6","now","chart","close","000 0 0.6","000 1 0.6","010 1 0.6","011 1 0.6"]', JSON.stringify(await at('last.log.filter((x) => typeof x !== "object")')));
} catch (e) { console.error('ERROR', e); failed++; } finally { await chrome.close(); site.close(); rmSync(folder, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
