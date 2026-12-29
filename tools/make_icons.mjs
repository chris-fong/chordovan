// Draws src/web/icons/icon-*.png from icon.svg, with Chrome.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../tests/browser/chrome.mjs';
import { root } from './shared.mjs';

const folder = join(root, 'src/web/icons'), svg = readFileSync(join(folder, 'icon.svg'), 'utf8'), chrome = await launch(join(root, 'dist'));
try {
  const page = await chrome.open('about:blank');
  for (const n of [16, 32, 48, 128, 180, 512]) {
    const data = await chrome.evaluate(page.session, `(async () => { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)}); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = ${n}; c.getContext('2d').drawImage(i, 0, 0, ${n}, ${n}); return c.toDataURL('image/png').split(',')[1]; })()`);
    writeFileSync(join(folder, `icon-${n}.png`), Buffer.from(data, 'base64'));
  }
} finally { await chrome.close(); }
