// Builds dist/, ready for "Load unpacked". Each script becomes one self-contained file.
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'dist');
const scripts = {
  background: ['src/extension/background.ts', 'es'], offscreen: ['src/extension/offscreen.ts', 'es'],
  delayProcessor: ['src/audio/delayProcessor.ts', 'es'], pageScript: ['src/extension/pageScript.ts', 'iife'],
  worker: ['src/extension/worker.ts', 'es'], netWorker: ['src/extension/netWorker.ts', 'es'], options: ['src/extension/options.ts', 'es'], youtubeTap: ['src/extension/youtubeTap.ts', 'iife'],
};
// Saved songs carry this mark; one made by other analysis code is read again
const mark = createHash('sha256');
for (const folder of ['src/analysis', 'src/songs']) for (const f of readdirSync(join(root, folder)).sort()) mark.update(f).update(readFileSync(join(root, folder, f)));
const analysis = mark.digest('hex').slice(0, 12);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await Promise.all(Object.entries(scripts).filter(([, [file]]) => existsSync(join(root, file))).map(([name, [file, format]]) => build({
  root, configFile: false, logLevel: 'warn', publicDir: false, define: { __ANALYSIS__: JSON.stringify(analysis) },
  build: {
    outDir: out, emptyOutDir: false, minify: false, target: 'chrome116',
    lib: { entry: join(root, file), formats: [format], name: 'chordPanel', fileName: () => `${name}.js` },
    rollupOptions: { external: ['onnxruntime-web/wasm'], output: { paths: { 'onnxruntime-web/wasm': './ort/ort.wasm.min.mjs' } } },
  },
})));
for (const f of ['manifest.json', 'offscreen.html', 'options.html', 'options.css']) copyFileSync(join(root, 'src/extension', f), join(out, f));
if (existsSync(join(root, 'src/extension/fonts'))) cpSync(join(root, 'src/extension/fonts'), join(out, 'fonts'), { recursive: true });
copyFileSync(join(root, 'node_modules/signalsmith-stretch/SignalsmithStretch.mjs'), join(out, 'stretch.js'));
mkdirSync(join(out, 'ort')); mkdirSync(join(out, 'models'));
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) copyFileSync(join(root, 'node_modules/onnxruntime-web/dist', f), join(out, 'ort', f));
for (const f of [0, 1, 2, 3, 4].map((k) => `net${k}.onnx`)) copyFileSync(join(root, 'models', f), join(out, 'models', f));
