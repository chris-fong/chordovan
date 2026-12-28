"""Writes reference data for the TypeScript tests from P6 (read-only), librosa and onnxruntime. Usage: make_fixtures.py [chroma|...]"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests/fixtures"
P6 = Path("/Users/chris/Documents/NTHU_FILES/Academics/Semester_7/DSP_Lab/Final_Project/P6")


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


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for part in sys.argv[1:] or ["chroma"]:
        globals()[part]()
