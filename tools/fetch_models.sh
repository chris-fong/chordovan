#!/bin/sh
# Downloads the chord model into models/ and verifies it. --second also fetches the fallback model.
set -eu
cd "$(dirname "$0")/.."
mkdir -p models

fetch() { # name url sha256
  if [ -f "models/$1" ] && echo "$3  models/$1" | shasum -a 256 -c - >/dev/null 2>&1; then
    echo "$1: already present, checksum ok"; return
  fi
  curl -fL --proto '=https' --retry 2 -o "models/$1.part" "$2" || { rm -f "models/$1.part"; exit 1; }
  if ! echo "$3  models/$1.part" | shasum -a 256 -c - >/dev/null 2>&1; then
    rm -f "models/$1.part"; echo "$1: checksum mismatch, file deleted" >&2; exit 1
  fi
  mv "models/$1.part" "models/$1"; echo "$1: downloaded, checksum ok"
}

fetch chords_lvc.onnx \
  https://huggingface.co/d0d0d9/prisjam-models/resolve/14b8f423144594e62d1a6c422321a8775f1b3db1/chords_lvc.onnx \
  71f178e0e51aca5dd0771a4f3be31db7ccea81b8916b572b5e906b7540184112

if [ -x .venv/bin/python ]; then .venv/bin/python tools/split_model.py >/dev/null && echo "split into net0.onnx to net4.onnx"; fi

if [ "${1:-}" = "--second" ]; then
  fetch chordnet.onnx \
    https://huggingface.co/musetric/chordmini-onnx/resolve/8ab85fc0f61439900cd07ac21257a43eac57075c/chordnet.onnx \
    1faee8e1cf168300afe0f47517e76836ac200c3841b0fb430fad7dfea5ad6394
fi
