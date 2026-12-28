# Model inputs and outputs: chords_lvc.onnx

Read from the downloaded file on 2026-12-28. Checksum verified by `tools/fetch_models.sh`.

Input: `cqt`, float32, `[1, frames, 252]`. Any number of frames.

| Output | Shape | Meaning, from the model's source code |
|---|---|---|
| `triad` | `[frames, 73]` | none, then maj, min, sus4, sus2, dim, aug x 12 roots from C |
| `bass` | `[frames, 13]` | none, then C..B |
| `seventh` | `[frames, 4]` | none, maj7, b7, bb7 |
| `ninth` | `[frames, 4]` | none, 9, #9, b9 |
| `eleventh` | `[frames, 3]` | none, 11, #11 |
| `thirteenth` | `[frames, 3]` | none, 13, b13 |

- Outputs are probabilities: Softmax is inside the graph and every row sums to 1. **Do not apply softmax again.**
- Five networks are averaged inside the graph (5 LSTM nodes, 50 convolutions). Opset 17.
- Matches what Task 11 expects, so no plan change.
