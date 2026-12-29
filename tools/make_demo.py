"""Writes the site's demo song, src/web/demo.mp3: an original 16 bars with slash chords. Needs numpy and ffmpeg."""
import subprocess
from pathlib import Path

import numpy as np

SR, BPM = 44100, 120
BEAT = 60 / BPM
LEAD = 0.4                                                            # a breath, so that the first beat is heard as one
OUT = Path(__file__).resolve().parents[1] / "src/web/demo.mp3"
rng = np.random.default_rng(7)
# bass note, chord notes (midi), beats
A, E, FM, D, CSM, BM = [57, 61, 64, 69], [56, 59, 64, 68], [57, 61, 66, 69], [57, 62, 66, 69], [56, 61, 64, 68], [59, 62, 66, 71]
BARS = [(45, A, 4), (44, E, 4), (42, FM, 4), (38, D, 4), (37, A, 4), (38, D, 4), (40, [57, 59, 64, 69], 2), (40, E, 2), (42, FM, 4),
        (41, [56, 61, 65, 68], 4), (42, FM, 4), (45, A, 4), (38, D, 4), (37, A, 4), (47, BM, 4), (44, E, 4), (45, A, 4)]
total = sum(b for *_, b in BARS) * BEAT + 2.5 + LEAD
mix = np.zeros((int(total * SR), 2))


def add(sound: np.ndarray, at: float, pan: float = 0.0) -> None:
    i = int(at * SR)
    n = min(len(sound), len(mix) - i)
    mix[i:i + n] += sound[:n, None] * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])


def tone(midi: float, sec: float, partials: list[float], decay: float, attack: float = 0.004) -> np.ndarray:
    t, f = np.arange(int(sec * SR)) / SR, 440 * 2 ** ((midi - 69) / 12)
    y = sum(a * np.sin(2 * np.pi * f * (k + 1) * t + k) * np.exp(-t * decay * (1 + 0.35 * k)) for k, a in enumerate(partials) if f * (k + 1) < 16000)
    return y * np.minimum(1, t / attack) * np.minimum(1, (sec - t) / 0.03)


def noise(sec: float, decay: float, smooth: int = 1) -> np.ndarray:
    n = int(sec * SR)
    y = rng.standard_normal(n + smooth)
    y = np.convolve(y, np.ones(smooth) / smooth, "valid")[:n] if smooth > 1 else np.diff(y[:n + 1], prepend=0)[:n]
    return y * np.exp(-np.arange(n) / SR * decay)


at = LEAD
for k, (bass, notes, beats) in enumerate(BARS):
    full = beats * BEAT
    for j, n in enumerate(notes):                                    # electric piano, gently rolled, with a push on the "and" of 2
        for start, level in ((0, 0.12), (1.5 * BEAT, 0.075)) if beats == 4 else ((0, 0.12),):
            add(level * tone(n, full - start, [1, 0.42, 0.12, 0.09, 0.03, 0.03], 1.1), at + start + 0.009 * j, -0.35 + 0.2 * j)
        t = np.arange(int(full * SR)) / SR                              # a soft pad
        pad = sum(np.sin(2 * np.pi * 440 * 2 ** ((n + d - 69) / 12) * t + j) + 0.3 * np.sin(4 * np.pi * 440 * 2 ** ((n + d - 69) / 12) * t) for d in (-0.05, 0.05))
        add(0.016 * pad * np.minimum(1, t / 0.12) * np.minimum(1, (full - t) / 0.1), at, 0.5 - 0.3 * j)
    for start, length in ((0, 1.45), (1.5, 0.45), (2, 1.45), (3.5, 0.45)) if beats == 4 else ((0, 1.45), (1.5, 0.45)):
        add(0.27 * tone(bass, length * BEAT, [1, 0.6, 0.3, 0.12, 0.05], 1.4, 0.006), at + start * BEAT)
    for b in range(beats):
        beat = (round((at - LEAD) / BEAT) + b) % 4
        t = np.arange(int(0.25 * SR)) / SR
        if beat in (0, 2):
            add(0.5 * np.sin(2 * np.pi * (48 * t + 6 * (1 - np.exp(-t * 32)))) * np.exp(-t * 15), at + b * BEAT)
        else:
            add(0.16 * noise(0.2, 24, 2) + 0.12 * np.pad(tone(55, 0.12, [1, 0.3], 26), (0, int(0.2 * SR) - int(0.12 * SR))), at + b * BEAT, 0.1)
        for half in (0, 0.5):
            add((0.035 if half else 0.05) * noise(0.07, 75), at + (b + half) * BEAT, 0.35)
    at += full
add(0.12 * sum(tone(n, 2.4, [1, 0.4, 0.12, 0.08], 1.2) for n in A), at), add(0.27 * tone(33, 2.4, [1, 0.6, 0.3, 0.12], 1.0), at)
mix = np.tanh(1.25 * mix / np.max(np.abs(mix)))
pcm = (mix * 0.86 * 32767).astype("<i2").tobytes()
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", "-b:a", "160k", "-map_metadata", "-1", str(OUT)], input=pcm, check=True)
print(OUT, f"{total:.1f} s, {OUT.stat().st_size // 1024} kB")
