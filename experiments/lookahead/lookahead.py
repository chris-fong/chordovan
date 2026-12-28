"""Test 3: how much is lost when the chord model hears only the last few seconds plus a short look-ahead?

Usage: .venv/bin/python experiments/lookahead/lookahead.py [audio folder]
"""
from __future__ import annotations

import json
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path

import librosa
import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper

ROOT = Path(__file__).resolve().parents[2]
FIVE, ONE = ROOT / "models/chords_lvc.onnx", ROOT / "models/chords_lvc_one.onnx"
SR, HOP, STEP_S = 22050, 512, 0.25
# the first second or two of a live run is shorter than librosa's lowest filters; it pads with silence and says so
warnings.filterwarnings("ignore", message="n_fft=.* is too large for input signal")
# hybrid_cqt is what the model was trained on; librosa is pinned because 2.0 removes it
warnings.filterwarnings("ignore", message="librosa.core.constantq", category=FutureWarning)
HEADS = {"triad": 73, "bass": 13, "seventh": 4, "ninth": 4, "eleventh": 3, "thirteenth": 3}


def one_network(path: Path) -> Path:
    """Cut the first of the five averaged networks out of the published file."""
    model = onnx.load(path)
    maker = {out: node for node in model.graph.node for out in node.output}
    # each output is ReduceMean(Concat(Unsqueeze(net 0), ..., Unsqueeze(net 4)))
    first = {h: maker[maker[maker[h].input[0]].input[0]].input[0] for h in HEADS}
    needed, todo = set(), list(first.values())
    while todo:
        node = maker.get(todo.pop())
        if node is not None and node.output[0] not in needed:
            needed.add(node.output[0])
            todo += node.input
    nodes = [n for n in model.graph.node if n.output[0] in needed]
    nodes += [helper.make_node("Identity", [src], [h]) for h, src in first.items()]
    used = {name for n in nodes for name in n.input}
    outputs = [helper.make_tensor_value_info(h, TensorProto.FLOAT, ["frames", d]) for h, d in HEADS.items()]
    graph = helper.make_graph(nodes, "one", list(model.graph.input), outputs,
                              [w for w in model.graph.initializer if w.name in used])
    out = helper.make_model(graph, opset_imports=model.opset_import, ir_version=model.ir_version)
    onnx.checker.check_model(out)
    onnx.save(out, ONE)
    return ONE


@lru_cache(maxsize=2)
def session(path: Path) -> ort.InferenceSession:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1  # songs run in parallel instead
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def features(x: np.ndarray) -> np.ndarray:
    c = librosa.hybrid_cqt(x, sr=SR, hop_length=HOP, fmin=librosa.note_to_hz("F#0"), n_bins=288,
                           bins_per_octave=36, tuning=None)
    return np.abs(c).T[:, 18:270].astype(np.float32)


def labels(feat: np.ndarray, model: Path) -> np.ndarray:
    """Most likely triad and bass index per frame."""
    triad, bass = session(model).run(["triad", "bass"], {"cqt": feat[None]})
    return np.stack([triad.argmax(1), bass.argmax(1)], axis=1)


def whole_song_labels(x: np.ndarray, model: Path = FIVE) -> np.ndarray:
    return labels(features(x), model)


def stream_many(x: np.ndarray, window_s: float, lookaheads: list[float], models: list[Path]) -> dict:
    """One simulated live run. Every STEP_S, reads the last window_s and keeps frames older than the look-ahead."""
    total = 1 + len(x) // HOP
    out = {(m, la): np.full((total, 2), -1) for m in models for la in lookaheads}
    done = dict.fromkeys(out, 0)
    step = 0
    while min(done.values()) < total:
        step += 1
        now = min(len(x), int(step * STEP_S * SR))
        ended = now == len(x)
        first = max(0, -(-(now - int(window_s * SR)) // HOP))
        due = {k: total if ended else max(0, int((now - k[1] * SR) // HOP) + 1) for k in out}
        if all(due[k] <= done[k] for k in out):
            continue
        feat = features(x[first * HOP:now])
        for m in models:
            lab = labels(feat, m)
            for k in out:
                if k[0] == m and due[k] > done[k]:
                    out[k][done[k]:due[k]] = lab[done[k] - first:due[k] - first]
                    done[k] = due[k]
    return out


def stream_labels(x: np.ndarray, window_s: float, lookahead_s: float, model: Path = FIVE) -> np.ndarray:
    return stream_many(x, window_s, [lookahead_s], [model])[model, lookahead_s]


def agreement(a: np.ndarray, b: np.ndarray) -> float:
    if a.shape != b.shape:
        raise ValueError(f"shapes differ: {a.shape} and {b.shape}")
    return float(np.mean(a == b))


def excerpt(path: Path) -> np.ndarray:
    """60 s starting at 30 s, or up to 60 s from the start if the song is shorter than 90 s."""
    long_enough = librosa.get_duration(path=path) >= 90
    return librosa.load(path, sr=SR, mono=True, offset=30 if long_enough else 0, duration=60)[0]


def measure(path: Path) -> list[dict]:
    x = excerpt(path)
    truth = whole_song_labels(x)
    rows = [("one", "whole song", None, whole_song_labels(x, ONE))]
    for window, models in ((5.0, [FIVE, ONE]), (10.0, [ONE])):
        for (m, la), lab in stream_many(x, window, [1.2, 2.2], models).items():
            rows.append(("five" if m == FIVE else "one", window, la, lab))
    return [{"song": path.stem, "networks": n, "window_s": w, "lookahead_s": la,
             "triad": agreement(truth[:, 0], lab[:, 0]), "bass": agreement(truth[:, 1], lab[:, 1])}
            for n, w, la, lab in rows]


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "audio"
    songs = sorted(p for p in folder.iterdir() if p.suffix.lower() in {".wav", ".mp3", ".flac", ".m4a", ".aif", ".aiff", ".ogg"})
    if not songs:
        sys.exit(f"no audio files in {folder}")
    one_network(FIVE)
    with ProcessPoolExecutor(max_workers=6) as pool:
        rows = [r for song in pool.map(measure, songs) for r in song]
    print(json.dumps(rows, indent=1))


if __name__ == "__main__":
    main()
