#!/bin/sh
# Copies the runtime and model next to the extension, because an extension can only load its own files.
set -eu
cd "$(dirname "$0")"
npm install --silent --no-audit --no-fund
../../tools/fetch_models.sh
mkdir -p vendor
D=node_modules/onnxruntime-web/dist
cp $D/ort.webgpu.min.mjs $D/ort.wasm.min.mjs $D/ort-wasm-simd-threaded.mjs $D/ort-wasm-simd-threaded.wasm \
   $D/ort-wasm-simd-threaded.asyncify.mjs $D/ort-wasm-simd-threaded.asyncify.wasm ../../models/chords_lvc.onnx vendor/
