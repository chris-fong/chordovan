# Test 3: accuracy with a short look-ahead

Status: **passes on this song, provisionally**. One song, chosen by Chris: GMS Live - Nyanyian Kemenangan (5:20, live, full band), read whole. Run 2026-12-28.

## Agreement with the whole-song reading, per frame

| Networks | Window | Look-ahead | Triad | Bass |
|---|---|---|---|---|
| Five | 5 s | 1.2 s | 90.4% | 96.7% |
| Five | 5 s | 2.2 s | 91.8% | 97.2% |
| One | 5 s | 1.2 s | 87.1% | 94.4% |
| One | 5 s | 2.2 s | 88.3% | 94.4% |
| One | whole song | - | 90.3% | 96.0% |

The pass line is 97%, so this does not pass outright. The whole-song reading is a second opinion, not the truth, so Chris judged the seven longest differences blind (`test-3-blind-check.md`). On the four he knows, the live-style reading was right every time and the whole-song reading once. Where they differ, live-style reading is not the worse one.

What this does not show: anything about the first minute, short differences under 0.8 s, or other songs. Task 17 measures accuracy properly.

- At 2:50 the live-style reading also has the F#m that Chris says follows. The whole-song reading misses it.
- The single network, live-style, was right at three of the four spots and wrong at 2:44 (C#m).

- About a third of the differences sit within 0.3 s of a chord change. Another third have the right root but another type.
- Worst stretch: 40-60 s, 32% different, just before the tempo jumps.
- One network loses about 3 points on triads and 2 on bass against five.

## The interlude Chris pointed out (7 beats for four bars, then 4/4)

- Before the bar count was known, a plain repeat search gave 7 beats as the strongest repeat from about 224 to 244 s, and 4/4 multiples on both sides.
- The 7-beat section runs from about 3:51 to 4:02: 11.0 s. Four bars of 7 at 152 BPM last 11.05 s.
- The chord model holds one C#m from 231.3 to 242.3 s, 27.7 beats, against 28 expected.
- In 228-244 s, five networks with 1.2 s look-ahead agree with the whole-song reading on 89% (triad) and 94% (bass).

These sections were found offline, with the whole song available. Doing it live is Task 14.

## Tempo

About 60 BPM until roughly 1:12, then 152 BPM (or 76, the usual half/double ambiguity). Not checked by a listener.
