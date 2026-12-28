# Stage 0: decision table

| Test | Result | Verdict | Consequence |
|---|---|---|---|
| 1. Capture Spotify and YouTube in Chrome, delayed | Chris reported both passed | Pass | Build on tab capture |
| 2. Model speed, limit 250 ms | Five networks: 142 ms with a 5 s window. One network: 26 ms. At 4x slowdown: 1260 and 253 ms | Pass on Chris's Mac | 5 s window. Five networks are too slow for ordinary laptops |
| 3. Accuracy with 1.2 s look-ahead | 90% agreement with whole-song reading; right at all 4 spots Chris could judge | Provisional pass, one song | Keep 1.2 s look-ahead. Measure properly in Task 17 |

## Recommendation

Continue to Stage 1, shipping both model sizes: five networks by default, switching to the single one by itself when the computer falls behind. The single one agrees about 3 points less.

## Decision

Chris, 2026-12-28: build, with both models. This also approves the tempo, time signature, key and two-view details in the design.
