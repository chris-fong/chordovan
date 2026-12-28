// Runs inside the offscreen page. One page per configuration: the thread count is fixed once the runtime starts.
const p95 = (s) => s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)];

async function bench({ backend, threads, frames, warmup, maxRuns, minRuns, maxMs, model = 'chords_lvc' }) {
  const gpu = backend === 'webgpu';
  const ort = await import(gpu ? './vendor/ort.webgpu.min.mjs' : './vendor/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = chrome.runtime.getURL('vendor/');
  ort.env.wasm.numThreads = threads;
  let device = '';
  if (gpu) {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('no WebGPU adapter in the offscreen page');
    device = `${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.description}`.trim();
  }
  const session = await ort.InferenceSession.create(chrome.runtime.getURL(`vendor/${model}.onnx`), { executionProviders: [backend] });
  const data = Float32Array.from({ length: frames * 252 }, Math.random);
  const run = async () => {
    const out = await session.run({ cqt: new ort.Tensor('float32', data, [1, frames, 252]) });
    return out.triad.data.length;          // reads the result back to the CPU, as real use must
  };
  for (let i = 0; i < warmup; i++) if ((await run()) !== frames * 73) throw new Error('unexpected output size');
  const times = [], began = performance.now();
  while (times.length < maxRuns && (times.length < minRuns || performance.now() - began < maxMs)) {
    const t = performance.now(); await run(); times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { model, backend, threads, frames, runs: times.length, median: times[times.length >> 1], p95: p95(times), max: times.at(-1), isolated: crossOriginIsolated, device };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'bench') return;
  bench(msg.config).then(reply, (e) => reply({ ...msg.config, error: String(e) }));
  return true;
});
