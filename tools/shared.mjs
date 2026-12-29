// What the extension and the site have in common.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The site that may ask the extension to read a YouTube song; tests add their own. */
export const SITES = ['https://chris-fong.github.io', ...(process.env.EXTRA_SITES?.split(',') ?? [])];
// Saved songs carry this mark; one made by other analysis code is read again
const mark = createHash('sha256');
for (const folder of ['src/analysis', 'src/songs']) for (const f of readdirSync(join(root, folder)).sort()) mark.update(f).update(readFileSync(join(root, folder, f)));
export const analysis = mark.digest('hex').slice(0, 12);

/** Copies the networks and what runs them. */
export function engine(out) {
  copyFileSync(join(root, 'node_modules/signalsmith-stretch/SignalsmithStretch.mjs'), join(out, 'stretch.js'));
  mkdirSync(join(out, 'ort')); mkdirSync(join(out, 'models'));
  for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) copyFileSync(join(root, 'node_modules/onnxruntime-web/dist', f), join(out, 'ort', f));
  for (const f of [0, 1, 2, 3, 4].map((k) => `net${k}.onnx`)) copyFileSync(join(root, 'models', f), join(out, 'models', f));
}
