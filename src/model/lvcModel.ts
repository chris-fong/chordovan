import * as ort from 'onnxruntime-web/wasm';
import { type ChordModel, HEADS, type ModelFrames } from './models.ts';

const BINS = 252;

/** Loads one network. Threads stay at one: more would need a browser setting that blocks tab capture. */
export async function loadLvcModel(url: URL, runtimeFolder?: string): Promise<ChordModel> {
  ort.env.wasm.numThreads = 1;
  if (runtimeFolder) ort.env.wasm.wasmPaths = runtimeFolder;
  const source = url.protocol === 'file:' ? new Uint8Array(await (await import(/* @vite-ignore */ 'node:fs/promises')).readFile(url)) : new Uint8Array(await (await fetch(url)).arrayBuffer());
  const session = await ort.InferenceSession.create(source, { executionProviders: ['wasm'] });
  return {
    async run(cqt, frames) {
      if (cqt.length !== frames * BINS) throw new RangeError(`model input must be ${frames} x 252 values, got ${cqt.length}`);
      const out = await session.run({ cqt: new ort.Tensor('float32', cqt, [1, frames, BINS]) });
      return { frames, ...Object.fromEntries(Object.keys(HEADS).map((h) => [h, out[h].data as Float32Array])) } as ModelFrames;
    },
  };
}
