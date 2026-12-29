// Builds site/, the web version, ready to be served as it is.
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { analysis, engine, root, SITES } from './shared.mjs';

const out = join(root, 'site'), web = join(root, 'src/web'), at = (...p) => join(root, ...p);
const scripts = { main: 'src/web/main.ts', worker: 'src/extension/worker.ts', netWorker: 'src/extension/netWorker.ts', delayProcessor: 'src/audio/delayProcessor.ts' };
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
await Promise.all(Object.entries(scripts).map(([name, file]) => build({
  root, configFile: false, logLevel: 'warn', publicDir: false, define: { __ANALYSIS__: JSON.stringify(analysis), __SITES__: JSON.stringify(SITES) },
  build: { outDir: out, emptyOutDir: false, minify: true, target: 'es2023', lib: { entry: at(file), formats: ['es'], fileName: () => `${name}.js` }, rollupOptions: { external: ['onnxruntime-web/wasm'], output: { paths: { 'onnxruntime-web/wasm': './ort/ort.wasm.min.mjs' } } } },
})));
writeFileSync(join(out, 'style.css'), ['src/extension/chord.css', 'src/extension/controls.css', 'src/web/style.css'].map((f) => readFileSync(at(f), 'utf8')).join('\n').replace(/^([\s\S]*?)(@font-face [^}]*})/, '$2\n$1'));
for (const f of ['index.html', 'demo.mp3']) copyFileSync(join(web, f), join(out, f));
cpSync(join(web, 'icons'), join(out, 'icons'), { recursive: true }); cpSync(at('src/extension/fonts'), join(out, 'fonts'), { recursive: true });
copyFileSync(at('THIRD-PARTY.txt'), join(out, 'licences.txt')); writeFileSync(join(out, '.nojekyll'), '');
engine(out);
