// Runs the live engine over a file, a quarter second at a time, as the extension would.
// Usage: node tools/run_engine.ts <22.05 kHz mono float32 file> [from s] [to s] [networks 1-5]
import { readFileSync } from 'node:fs';
import { ChordEngine } from '../src/analysis/engine.ts';
import { formatChord } from '../src/analysis/names.ts';
import { loadLvcModel } from '../src/model/lvcModel.ts';
import { AveragedModel } from '../src/model/models.ts';

const [file, from = '0', to = '1e9', networks = '5'] = process.argv.slice(2), RATE = 22050, STEP = Math.floor(RATE / 4);
const bytes = readFileSync(file), all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const start = Math.round(+from * RATE), x = all.subarray(start, Math.min(all.length, Math.round(+to * RATE)));
const model = new AveragedModel(await Promise.all(Array.from({ length: +networks }, (_, k) => loadLvcModel(new URL(`../models/net${k}.onnx`, import.meta.url)))));
const engine = new ChordEngine(model);
for (let at = 0; at + STEP <= x.length; at += STEP) {
  engine.push(x.subarray(at, at + STEP));
  for (const e of await engine.update()) console.log(JSON.stringify({ id: e.id, start: +(e.startSec + +from).toFixed(2), chord: formatChord(e.label, null), revised: e.revised }));
}
