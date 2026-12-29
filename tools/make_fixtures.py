"""Writes reference data for the TypeScript tests from P6 (read-only), librosa and onnxruntime. Usage: make_fixtures.py [chroma|...]"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests/fixtures"
P6 = Path(os.environ.get("P6", "../P6"))              # the course project the first tests were checked against


def save(name: str, array: np.ndarray, dtype: str = "<f4") -> dict:
    np.ascontiguousarray(array).astype(dtype).tofile(OUT / f"{name}.bin")
    return {"file": f"{name}.bin", "dtype": dtype, "shape": list(np.shape(array))}


def index(name: str, data: dict) -> None:
    (OUT / f"{name}.json").write_text(json.dumps(data, indent=1) + "\n")


def chroma() -> None:
    sys.path.insert(0, str(P6 / "code"))
    from chordcore import Params, run_stream, viterbi

    out = {}
    for key, name in (("clean", "song1_C_G_Am_F"), ("noisy", "song3_E_A_B_C#m_noisy")):
        x, sr = sf.read(P6 / "data" / f"{name}.wav", dtype="int16", stop=5 * 44100)
        fr = run_stream(x, Params(sr), center=False)
        out[key] = {"sr": sr, "input": save(f"{key}-input", x, "<i2"), "chroma": save(f"{key}-chroma", fr.chroma),
                    "level": save(f"{key}-level", fr.level_db), "t": save(f"{key}-t", fr.t)}
    scores = fr.states
    out["viterbi"] = {"scores": save("viterbi-scores", scores), "path": save("viterbi-path", viterbi(scores, 20.0, 0.95), "<i4")}
    index("chroma", out)


def _features(x: np.ndarray, cents: float) -> np.ndarray:
    import librosa

    c = librosa.hybrid_cqt(x, sr=22050, hop_length=512, fmin=librosa.note_to_hz("F#0"), n_bins=288,
                           bins_per_octave=36, tuning=cents * 36 / 1200)
    return np.abs(c).T[:, 18:270].astype(np.float32)


def _band(cents: float) -> np.ndarray:
    """4 s of C, G/B, Am, F with bass and noise drums."""
    sr, rng, out = 22050, np.random.default_rng(3), []
    for bass, *notes in ((36, 60, 64, 67), (35, 59, 62, 67), (33, 57, 60, 64), (41, 57, 60, 65)):
        t = np.arange(sr) / sr
        y = sum(0.08 * 0.7 ** (h - 1) * np.exp(-t * (1 + 0.5 * h)) * np.sin(2 * np.pi * h * 440 * 2 ** ((m - 69 + cents / 100) / 12) * t + h)
                for m in (bass, *notes) for h in range(1, 9) if h * 440 * 2 ** ((m - 69) / 12) < 9000)
        hits = np.exp(-(t % 0.25) * 40) * rng.standard_normal(sr) * 0.05
        out.append(y + hits)
    return np.concatenate(out).astype(np.float32)


def model() -> None:
    """Model input and output. The real song goes to audio/, which is never committed."""
    import onnxruntime as ort

    full = ort.InferenceSession(str(ROOT / "models/chords_lvc.onnx"), providers=["CPUExecutionProvider"])
    names = ["triad", "bass", "seventh", "ninth", "eleventh", "thirteenth"]
    data = {}
    for key, cents in (("tuned", 0.0), ("sharp", 30.0)):
        x = _band(cents)
        f = _features(x, cents)
        data[key] = {"cents": cents, "input": save(f"model-{key}-input", x), "cqt": save(f"model-{key}-cqt", f)}
        if key == "tuned":
            data[key]["heads"] = {n: save(f"model-{key}-{n}", v) for n, v in zip(names, full.run(names, {"cqt": f[None]}))}
    index("model", data)
    song = ROOT / "audio/GMS Live - Nyanyian Kemenangan.mp3"
    if song.exists():
        import librosa

        x = librosa.load(song, sr=22050, mono=True, offset=225, duration=10)[0]
        x.astype("<f4").tofile(ROOT / "audio/fixture-song.bin")
        _features(x, 0.0).tofile(ROOT / "audio/fixture-song-cqt.bin")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for part in sys.argv[1:] or ["chroma", "model"]:
        globals()[part]()
