const out = document.getElementById('out');
const LIMITS = { warmup: 10, maxRuns: 200, minRuns: 40, maxMs: 6000 };

// Also called by drive.mjs. A fresh offscreen page for every configuration.
self.runOne = async (config) => {
  if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['WORKERS'], justification: 'Times the chord model' });
  await self.beforeRun?.();
  const r = await chrome.runtime.sendMessage({ type: 'bench', config: { ...LIMITS, ...config } });
  await chrome.offscreen.closeDocument();
  return r;
};

const line = (r) => `${r.backend} ${r.threads} thread(s), ${(r.frames * 512 / 22050).toFixed(0)} s: ` +
  (r.error ?? `median ${r.median.toFixed(0)} ms, p95 ${r.p95.toFixed(0)} ms, ${r.runs} runs`);

if (!location.hash.includes('manual')) {
  for (const [backend, threads] of [['webgpu', 1], ['wasm', 1], ['wasm', 4]])
    for (const frames of [216, 431, 862]) out.textContent += line(await self.runOne({ backend, threads, frames })) + '\n';
  document.getElementById('state').textContent = 'Done.';
}
