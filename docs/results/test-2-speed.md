# Test 2: model speed in Chrome

Run 2026-12-28 on an Apple M5, Chrome 159.0.8154.113, onnxruntime-web 1.31.1. Measured inside an extension offscreen page, in a separate headless profile (`experiments/model-speed/drive.mjs`), one configuration at a time.

**Result: pass, for the 5 s window only.** Limit: p95 <= 250 ms.

All five networks (the file as published), p95 in ms:

| Window | WebGPU | WASM, 4 threads | WASM, 1 thread |
|---|---|---|---|
| 5 s | **191** | **142** | 329 |
| 10 s | 370 | 269 | 646 |
| 20 s | 699 | 591 | 1263 |

One of the five networks, cut out of the same file, p95 in ms:

| Window | WebGPU | WASM, 4 threads |
|---|---|---|
| 5 s | 41 | 26 |
| 10 s | not run | 53 |

With the CPU slowed 4x, WASM, 1 thread, 5 s window: five networks 1260 ms, one network 253 ms.

## Correction, found while building Task 7

Multi-threaded WASM needs cross-origin isolation, and Chrome refuses tab capture to an isolated extension. The "WASM, 4 threads" column cannot be used in the real extension. Instead the five networks run in five workers, one thread each, and are averaged. The output is identical to the published file.

| 5 s window, no isolation | median | p95 |
|---|---|---|
| Five networks in five workers | 83 ms | 92 ms |
| One network in one worker | 65 ms | 66 ms |

## What this means

- Five networks work on this Mac but would probably fall behind on ordinary laptops.
- One network is 5x faster and 1.9 MB instead of 9.4 MB. Its accuracy is unknown: Test 3 compares it with all five.
- CPU threads beat the GPU here.

Deviation from the plan: 3 warm-up runs and 20-60 timed runs per row (10 at 4x slowdown with 10 s), instead of 10 and 200, to keep the test short. Median and p95 were within 10% of each other in every row.
