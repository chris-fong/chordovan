// Builds dist/, ready for "Load unpacked". Each script becomes one self-contained file.
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { analysis, engine, root, SITES } from './shared.mjs';

const out = join(root, process.env.OUT ?? 'dist');
const scripts = {
  background: ['src/extension/background.ts', 'es'], offscreen: ['src/extension/offscreen.ts', 'es'],
  delayProcessor: ['src/audio/delayProcessor.ts', 'es'], pageScript: ['src/extension/pageScript.ts', 'iife'],
  worker: ['src/extension/worker.ts', 'es'], netWorker: ['src/extension/netWorker.ts', 'es'], options: ['src/extension/options.ts', 'es'], youtubeTap: ['src/extension/youtubeTap.ts', 'iife'],
};
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await Promise.all(Object.entries(scripts).filter(([, [file]]) => existsSync(join(root, file))).map(([name, [file, format]]) => build({
  root, configFile: false, logLevel: 'warn', publicDir: false, define: { __ANALYSIS__: JSON.stringify(analysis), __SITES__: JSON.stringify(SITES) },
  build: {
    outDir: out, emptyOutDir: false, minify: false, target: 'chrome116',
    lib: { entry: join(root, file), formats: [format], name: 'chordPanel', fileName: () => `${name}.js` },
    rollupOptions: { external: ['onnxruntime-web/wasm'], output: { paths: { 'onnxruntime-web/wasm': './ort/ort.wasm.min.mjs' } } },
  },
})));
for (const f of ['manifest.json', 'offscreen.html', 'options.html', 'options.css']) copyFileSync(join(root, 'src/extension', f), join(out, f));
if (existsSync(join(root, 'src/extension/fonts'))) cpSync(join(root, 'src/extension/fonts'), join(out, 'fonts'), { recursive: true });
cpSync(join(root, 'src/web/icons'), join(out, 'icons'), { recursive: true });
copyFileSync(join(root, 'THIRD-PARTY.txt'), join(out, 'licences.txt'));
engine(out);
