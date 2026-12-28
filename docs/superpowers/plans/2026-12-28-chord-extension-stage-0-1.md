# Chord Extension, Stages 0 and 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove the three risky assumptions, then build a Chrome extension that shows live chords with slash bass, on time, for any tab.

**Architecture:** The tab's audio is captured into an offscreen page, held in a 4 s ring buffer, then played. A worker analyses the same audio with a pretrained chord model plus DSP ported from P6, and sends timed chord names to a panel on the page. Analysis code never imports browser APIs.

**Tech Stack:** TypeScript 7.1, Vite 8.4, Vitest 5.1, onnxruntime-web 1.31.1, Manifest V3 (Chrome 116+). Python 3.13 with librosa and onnxruntime for test data only.

**Spec:** `docs/superpowers/specs/2026-12-28-chord-extension-design.md`

**Not in this plan:** saved charts, YouTube/Spotify song tracking, the jazz switch, Firefox and store release (spec stages 2-5). Each gets its own plan after Task 4, because the test results can change them.

## Global Constraints

- **Execution:** built in the main session with one review at the end (Chris, 2026-12-28).
- Playback delay is exactly 4.0 s on every site (Chris, 2026-12-28; Task 1 was run at 2.0 s). Keep it as one named constant, `DELAY_S`. No full-song scan. No switch for the delay.
- A chord must be ready 1.8 s after capture: update every 0.25 s, analysis p95 <= 0.35 s, look-ahead 1.2 s.
- Audio never leaves the computer and is never stored. No analytics, no network requests at run time.
- An uncertain slash, tempo, time signature or key is left out, never guessed.
- Chord times are never rounded to a beat. Only the Chart view's written position is.
- Analysis failure or slowness must never interrupt sound.
- Standard names shown: maj, min, 7, maj7, m7, sus2, sus4, add9, 6, dim, aug, m7b5, each with any slash bass.
- P6 lives at `/Users/chris/Documents/NTHU_FILES/Academics/Semester_7/DSP_Lab/Final_Project/P6` and is read-only.
- Model files are never committed. `tools/fetch_models.sh` downloads them and checks SHA-256. **Ask Chris before the first download.**
- All paths below are relative to `/Users/chris/Documents/My_CodeBase/chord-extension`.
- Skills while building: `superpowers:test-driven-development` for every task with tests, `superpowers:systematic-debugging` for any failure, `superpowers:verification-before-completion` before ticking a task off.
- Skills for the panel (Task 16): `emil-design-eng`, `apple-design` and `animate` are the main rules; `gestures`, `break-ui`, `animation-performance` and `review-animations` support them. Values come from the spec's "Look and motion" section and `design/panel-mockup.html`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Never push.

## Review Focus

1. Output device or sample rate changes (44.1, 48, 96 kHz, Bluetooth headset): chords stay correct, sound continues. Tested in Task 8.
2. Toolbar button clicked twice, or on a second tab: turns off, or moves; never two copies of the sound. Tested in Task 7.
3. Repeated fast skipping: no chord from before the skip ever appears. Tested in Task 16.
4. Tab closed, navigated away, or computer slept: capture is released and a new click starts cleanly. Tested in Task 7.
5. A three-hour mix: memory stays bounded. Tested in Task 13.

6. Rubato or a tempo jump: the beat recovers, and no bar is drawn while it is lost. Tested in Task 14.

## File Structure

| Path | Responsibility |
|---|---|
| `experiments/spotify-capture/` | Test 1. Throwaway |
| `experiments/model-speed/` | Test 2. Throwaway |
| `experiments/lookahead/` | Test 3. Throwaway |
| `docs/results/` | Recorded test results |
| `tools/` | Model download, Python test-data generators, scoring |
| `src/analysis/types.ts`, `names.ts`, `key.ts` | Chord types, reduction, spelling, key |
| `src/analysis/resample.ts`, `fft.ts`, `chroma.ts`, `peaks.ts`, `tuning.ts` | DSP front end |
| `src/analysis/cqt.ts` | Model input |
| `src/analysis/chordSpace.ts`, `viterbi.ts` | Model output to chord sequence |
| `src/analysis/bass.ts`, `slash.ts` | Bass reading and slash decision |
| `src/analysis/onsets.ts`, `rhythm.ts` | Tempo, beats, time signature, position in the bar |
| `src/analysis/keyTracker.ts` | Key over time |
| `src/analysis/engine.ts` | Streams audio in, chord events out |
| `src/model/lvcModel.ts` | onnxruntime wrapper |
| `src/audio/delayLine.ts`, `delayProcessor.ts` | Pausable 4 s buffer and its audio worklet |
| `src/extension/` | Background, offscreen page, worker, page script, panel, messages |

---

# Stage 0: the three tests

### Task 1: Test Spotify capture and delay

**Files:**
- Create: `.gitignore` (`node_modules`, `dist`, `models`, `.venv`, `audio`), `experiments/spotify-capture/{manifest.json,background.js,offscreen.html,offscreen.js}`, `docs/results/test-1-capture.md`

**Interfaces:** Produces the pass/fail result used by Task 4. No code is reused.

- [ ] **Step 1:** Run `git init` and commit the existing `docs/` folder.
- [ ] **Step 2: Write `manifest.json`:**

```json
{
  "manifest_version": 3,
  "name": "Capture test",
  "version": "0.0.1",
  "minimum_chrome_version": "116",
  "permissions": ["tabCapture", "offscreen", "activeTab"],
  "background": { "service_worker": "background.js" },
  "action": { "default_title": "Start or stop capture test" }
}
```

- [ ] **Step 3: Write `background.js`.** On toolbar click: create the offscreen page with reason `USER_MEDIA`, call `chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id })`, and send the ID to the page. A second click closes the offscreen page. Show each second's level on the badge.
- [ ] **Step 4: Write `offscreen.js`.** Open the stream with the exact constraint below, connect it through a `DelayNode` of 2.0 s to the speakers, and report the RMS level in dBFS once a second.

```js
navigator.mediaDevices.getUserMedia({
  audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } }
})
```

- [ ] **Step 5: Chris runs it.** Load the folder at `chrome://extensions`, sign in to Spotify, play a song for 60 s, click the button. Repeat on YouTube as the control.

Pass, on both sites:
- Level above -60 dBFS in at least 57 of 60 seconds.
- Sound is heard 2 s late, with no undelayed copy underneath.
- A second click restores normal playback at once.

- [ ] **Step 6:** Record levels, Chrome version and what Chris heard in `docs/results/test-1-capture.md`. Commit.

**If Spotify fails: stop and return to Chris.**

### Task 2: Test model speed

**Files:**
- Create: `tools/fetch_models.sh`, `tools/requirements.txt` (`numpy`, `librosa`, `soundfile`, `onnx`, `onnxruntime`), `experiments/model-speed/{manifest.json,background.js,offscreen.html,bench.js}`, `docs/results/model-io.md`, `docs/results/test-2-speed.md`

**Interfaces:** Produces `models/chords_lvc.onnx`, and `docs/results/model-io.md` with the exact input/output names and shapes, and whether outputs are probabilities or raw scores. Tasks 3 and 11 rely on both.

- [x] **Step 1:** Ask Chris to approve the 9.4 MB download.
- [ ] **Step 2: Write `tools/fetch_models.sh`.** It downloads to `models/` and deletes the file and exits 1 on a hash mismatch.

| File | Source (pinned) | SHA-256 |
|---|---|---|
| `chords_lvc.onnx` | `huggingface.co/d0d0d9/prisjam-models/resolve/14b8f423144594e62d1a6c422321a8775f1b3db1/chords_lvc.onnx` | `71f178e0e51aca5dd0771a4f3be31db7ccea81b8916b572b5e906b7540184112` |
| `chordnet.onnx` (only with `--second`) | `huggingface.co/musetric/chordmini-onnx/resolve/8ab85fc0f61439900cd07ac21257a43eac57075c/chordnet.onnx` | `1faee8e1cf168300afe0f47517e76836ac200c3841b0fb430fad7dfea5ad6394` |

- [ ] **Step 3:** Create `.venv`, install `tools/requirements.txt`, print the graph's inputs and outputs, and write `model-io.md`. Expected from the source code: input of 252 frequency bins per frame; six outputs of sizes 73, 13, 4, 4, 3, 3. If they differ, record what is there and correct Task 11 before continuing.
- [ ] **Step 4: Write the benchmark** as an extension offscreen page, because that is where the model will really run. Bundle onnxruntime-web locally; allow `'wasm-unsafe-eval'` in the extension CSP. Use random input of 216, 431 and 862 frames (5, 10, 20 s). For each of WebGPU, WASM with 1 thread, and WASM with 4 threads: 10 warm-up runs, then 200 timed runs. Report median and p95.
- [ ] **Step 5:** Run on Chris's Mac. **Pass: p95 <= 250 ms for at least one window length and backend**, leaving 100 ms for the rest of the analysis.
- [ ] **Step 6:** Repeat WASM with 1 thread under Chrome's 4x CPU slowdown. This has no pass mark. An Apple M5 is much faster than most users' computers, so this number shows who else can run it.
- [ ] **Step 7:** Record all numbers in `test-2-speed.md`. Commit.

**If it fails:** ask Chris to approve the 17 MB second model and repeat Steps 4-7 with input `[16, 108, 144]`. If that fails too, take "DSP only" to Task 4.

### Task 3: Test accuracy with 1.2 s look-ahead

**Files:**
- Create: `experiments/lookahead/{lookahead.py,test_lookahead.py}`, `docs/results/test-3-lookahead.md`

**Interfaces:** Consumes `models/chords_lvc.onnx` and `model-io.md`. Produces the chosen window length `WINDOW_S`, used by Task 13.

- [ ] **Step 1:** Ask Chris to put at least 10 full-band songs he owns in `audio/` (ignored by git), several with slash chords.
- [ ] **Step 2: Write the failing tests:**

```python
def test_agreement_counts_matching_frames():
    assert agreement(np.array([1, 1, 2, 2]), np.array([1, 1, 2, 3])) == 0.75

def test_streaming_never_reads_future_audio():
    x = np.random.default_rng(0).standard_normal(22050 * 12).astype(np.float32)
    y = x.copy(); y[22050 * 8:] = 0
    a = stream_labels(x, window_s=5.0, lookahead_s=1.2)
    b = stream_labels(y, window_s=5.0, lookahead_s=1.2)
    n = int((8.0 - 1.2 - 0.25) * 22050 / 512)
    assert np.array_equal(a[:n], b[:n])
```

- [ ] **Step 3:** Run `.venv/bin/python -m pytest experiments/lookahead -q`. Expected: FAIL, names not defined.
- [ ] **Step 4: Implement** in `lookahead.py`:
  - `features(x) -> ndarray[frames, 252]`: `abs(librosa.hybrid_cqt(x, sr=22050, hop_length=512, fmin=note_to_hz('F#0'), n_bins=288, bins_per_octave=36, tuning=None)).T[:, 18:270]`
  - `whole_song_labels(x)` and `stream_labels(x, window_s, lookahead_s)`, both `-> ndarray[frames, 2]` holding the most likely triad and bass index per frame. Streaming recomputes from the last `window_s` of audio every 0.25 s and keeps only frames older than `lookahead_s`.
  - `agreement(a, b) -> float`
  - `one_network(path) -> path`: cuts the first of the five averaged networks into `models/chords_lvc_one.onnx`
- [ ] **Step 5:** Run the tests. Expected: PASS.
- [ ] **Step 6:** Measure every song with a 5 s window, the only one that passed Test 2 with all five networks; add 10 s for the single network, which passed there too. Compare one network and five, with look-ahead of 1.2 s and 2.2 s (the longer one would cut the preview to 1.2 s). Report triad and bass agreement with the whole-song, five-network reading, per song and overall.
- [ ] **Step 7: Judge.**
  - Overall agreement >= 97%: pass. It cannot then be more than 3 points worse than whole-song reading.
  - Below 97%: disagreement does not prove it is worse. Chris labels the 5 tuning excerpts now (format in Task 17), and both versions are scored against them. Pass if streaming is at most 3 points worse.
- [ ] **Step 8:** Record results and the shortest passing `WINDOW_S` that also passed Task 2. Commit.

### Task 4: Decision point

**Files:** Create `docs/results/stage-0.md`

- [ ] **Step 1:** Write one table: test, result, pass or fail, consequence.
- [ ] **Step 2: Stop. Chris decides whether to continue.**

Tasks 5-17 assume the first model passed. With the second model, rewrite Tasks 10-12 first. With DSP only, drop Tasks 10-11 and extend P6's templates in Task 12.

---

# Stage 1: live chords in Chrome

### Task 5: Chord types, names and key

**Files:**
- Create: `package.json`, `tsconfig.json` (strict), `vite.config.ts`, `src/analysis/{types,names,key}.ts`
- Test: `tests/analysis/{names,key}.test.ts`

**Interfaces — Produces:**

```ts
export type Quality =
  | 'maj' | 'min' | '7' | 'maj7' | 'm7' | 'sus2' | 'sus4' | 'add9' | '6' | 'dim' | 'aug' | 'm7b5'
  | '9' | 'maj9' | 'm9' | '11' | '13' | '7b9' | '7#9' | '7b5' | '7#5' | 'dim7' | '7sus4';
export interface ChordLabel { root: number; quality: Quality; bass: number }   // pitch classes, C = 0
export interface Key { tonic: number; mode: 'major' | 'minor' }
export function toStandard(q: Quality): Quality;
export function formatChord(c: ChordLabel | null, key: Key | null): string;     // null -> "N.C."
export function estimateKey(chromaSum: Float32Array): Key | null;
export interface ChordParts { root: string; quality: string; bass: string | null }  // for drawing, with real sharp and flat signs
export function chordParts(c: ChordLabel, key: Key | null): ChordParts;
```

- [ ] **Step 1: Write the failing tests:**

```ts
test.each([
  [{ root: 7, quality: 'maj', bass: 11 }, null, 'G/B'],
  [{ root: 4, quality: 'maj', bass: 8 }, null, 'E/G#'],     // bass spelled from the chord, not "Ab"
  [{ root: 0, quality: 'min', bass: 3 }, null, 'Cm/Eb'],
  [{ root: 0, quality: 'maj', bass: 5 }, null, 'C/F'],
  [{ root: 9, quality: 'm7', bass: 9 }, null, 'Am7'],
  [{ root: 10, quality: 'maj', bass: 10 }, { tonic: 5, mode: 'major' }, 'Bb'],
  [{ root: 10, quality: 'maj', bass: 10 }, { tonic: 11, mode: 'major' }, 'A#'],
  [{ root: 1, quality: 'maj', bass: 1 }, null, 'C#'],
  [{ root: 8, quality: 'maj', bass: 8 }, null, 'Ab'],
])('formats %o in %o as %s', (c, k, s) => expect(formatChord(c as ChordLabel, k as Key)).toBe(s));

test('no chord', () => expect(formatChord(null, null)).toBe('N.C.'));

test('parts for drawing use real accidentals', () =>
  expect(chordParts({ root: 6, quality: 'm7b5', bass: 1 }, null)).toEqual({ root: 'F\u266F', quality: 'm7\u266D5', bass: 'C\u266F' }));

test.each([['9','7'],['11','7'],['13','7'],['7b9','7'],['7#9','7'],['7b5','7'],['7#5','7'],
  ['maj9','maj7'],['m9','m7'],['dim7','dim'],['7sus4','sus4'],['add9','add9'],['6','6']])
  ('%s reduces to %s', (a, b) => expect(toStandard(a as Quality)).toBe(b));

test('C major scale is C major', () =>
  expect(estimateKey(Float32Array.from([5,0,3,0,4,3,0,5,0,3,0,2]))).toEqual({ tonic: 0, mode: 'major' }));
test('flat chroma has no key', () => expect(estimateKey(new Float32Array(12).fill(1))).toBeNull());
```

- [ ] **Step 2:** Run `npx vitest run tests/analysis`. Expected: FAIL.
- [ ] **Step 3: Implement.** Roots: pick the spelling nearest the key on the circle of fifths; without a key use C#, Eb, F#, Ab, Bb. Bass: count letter names up from the root (2nd = 1, 3rd = 2, 4th = 3, 5th = 4, 6th = 5, 7th = 6); if that needs a double sharp or flat, use the plain spelling. Key: Krumhansl-Kessler profile correlation; return null if the best is below 0.6 or leads the second by less than 0.02.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 6: Pausable 4 s buffer

**Files:** Create `src/audio/delayLine.ts`. Test: `tests/audio/delayLine.test.ts`

**Interfaces — Produces:**

```ts
export class DelayLine {
  constructor(channels: number, delayFrames: number, fadeFrames: number);
  process(input: Float32Array[], output: Float32Array[]): void;
  pause(): void;
  resume(): void;
  flush(): void;
  readonly playedFrames: number;   // capture-frame index now at the speakers
}
```

- [ ] **Step 1: Write failing tests**, feeding a counting signal (sample n has value n) in blocks of 128, with a delay of 192000 and a fade of 480:
  - `delays by exactly 192000 frames`: output at frame 192000 + n equals n; everything before is 0.
  - `pause loses nothing`: pause at frame 300000, feed 50000 more frames, resume. After the fade-in, the output continues from the sample where pause began, with no gap or repeat in the sequence.
  - `input while paused is dropped`: silence sent by the paused page does not appear after resume.
  - `pause fades`: output reaches 0 within 480 frames, and no step between samples exceeds 1/480 of the level (constant input).
  - `flush refills`: after `flush()` the next 192000 output frames are 0, then the first sample fed after the flush.
  - `handles block sizes 1, 128 and 4096` with the same result.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** with a fixed ring allocated in the constructor. `process` must not allocate, because it runs on the audio thread. The fade-out reads ahead without moving the read position.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 7: Chrome capture with buffered playback

**Files:**
- Create: `src/extension/{manifest.json,background.ts,offscreen.html,offscreen.ts,pageScript.ts,messages.ts,session.ts}`, `src/audio/delayProcessor.ts`
- Test: `tests/extension/session.test.ts`

**Interfaces:**
- Consumes: `DelayLine`, `ChordParts` (Task 5).
- Produces:

```ts
export type Status = 'listening' | 'playing' | 'paused' | 'slow' | 'blocked' | 'off';
export type Msg =
  | { type: 'start'; streamId: string; tabId: number; epoch: number }
  | { type: 'stop' }
  | { type: 'media'; event: 'play' | 'pause' | 'seek' }
  | { type: 'status'; status: Status }
  | { type: 'chord'; epoch: number; id: number; atSec: number; parts: ChordParts | null };   // null = N.C.
export class Session {                      // pure state machine, no chrome.* calls
  onToolbarClick(tabId: number): Action[];  // Action: {do:'start'|'stop', tabId}
  onTabGone(tabId: number): Action[];       // closed, navigated away, or stream ended
  onMedia(event: 'play' | 'pause' | 'seek'): void;
  readonly epoch: number;                   // rises on every start and seek
  readonly activeTab: number | null;
}
```

- [ ] **Step 1: Write failing `Session` tests:**
  - Click on tab 1 gives `[start 1]`; a second click gives `[stop 1]`.
  - Click on tab 1, then tab 2, gives `[stop 1, start 2]` in that order.
  - `onTabGone(1)` while active gives `[stop 1]`; the next click on tab 1 gives `[start 1]`.
  - `onTabGone(2)` while tab 1 is active gives `[]`.
  - Each seek raises `epoch` by 1; pause and play do not.
- [ ] **Step 2:** Run. Expected: FAIL. Implement `Session`. Run. Expected: PASS.
- [ ] **Step 3: Implement the wiring.**
  - Manifest: `minimum_chrome_version` 116; permissions `tabCapture`, `offscreen`, `activeTab`, `scripting`, `storage`; no host permissions yet.
  - `delayProcessor.ts` runs `DelayLine` with a delay of `Math.round(DELAY_S * sampleRate)` and a fade of 10 ms, and also posts captured blocks to the page for analysis.
  - `pageScript.ts` listens on `document` in the capture phase for `play`, `pause` and `seeking` from any media element.
  - When the stream track ends, or no audio arrives for 5 s after waking from sleep, treat it as `onTabGone`.
  - If all captured samples are exactly 0 for 10 s while the page reports it is playing, send status `blocked` and stop, which restores normal sound.
- [ ] **Step 4: Check in Chrome on YouTube:** sound is 4 s late; pause is immediate; resume continues without loss; a skip gives about 4 s of silence, then sound; closing the tab ends capture; clicking twice never doubles the sound.
- [ ] **Step 5:** Commit.

### Task 8: Resampling and chroma, matched to P6

**Files:**
- Create: `src/analysis/{resample,fft,chroma}.ts`, `tools/make_fixtures.py`, `tests/fixtures/`
- Test: `tests/analysis/{resample,chroma}.test.ts`

**Interfaces — Produces:**

```ts
export class Resampler { constructor(inRate: number, outRate: number); push(x: Float32Array): Float32Array }
export function rfftMag(x: Float32Array): Float32Array;                       // power-of-two length
export interface ChromaFrame { t: number; chromaLin: Float32Array; chroma: Float32Array; levelDb: number }
export class ChromaStream { constructor(sr: number, tuningCents?: number); push(x: Float32Array): ChromaFrame[] }
```

- [ ] **Step 1: Write `tools/make_fixtures.py`.** It imports P6's `chordcore`, runs `run_stream(x, Params(sr), center=False)` on the first 10 s of `song1_C_G_Am_F.wav` and `song3_E_A_B_C#m_noisy.wav`, and saves the input, `chroma` and `level_db` as float32 files with a JSON index.
- [ ] **Step 2: Write failing tests:**
  - Chroma matches P6 within 1e-3 per value, and level within 0.05 dB, on both files.
  - The result is identical for pushes of 128, 1000 and 48000 samples.
  - 44.1, 48 and 96 kHz to 22.05 kHz: a 1 kHz tone keeps its level within 0.1 dB; a 15 kHz tone is at least 60 dB down.
  - Total output length is within 1 sample of input length x 22050 / inRate after 60 s.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4: Implement.** Port `chroma_filterbank` and `ChromaStream._analyse` with P6's default `Params`. Resampler: windowed-sinc low-pass FIR in polyphase form, Kaiser window, stopband from 11.025 kHz.
- [ ] **Step 5:** Run. Expected: PASS. Commit.

### Task 9: Spectral peaks and tuning

**Files:** Create `src/analysis/{peaks,tuning}.ts`. Test: `tests/analysis/{peaks,tuning}.test.ts`

**Interfaces — Produces:**

```ts
export interface Peak { freq: number; amp: number }
export function findPeaks(mag: Float32Array, sr: number, nfft: number, floorDb?: number): Peak[];
export class SteadyPeaks {             // drops drum hits: keeps peaks that last
  constructor(minFrames?: number, maxJumpCents?: number);   // defaults 3, 50
  push(peaks: Peak[]): Peak[];
}
export class TuningEstimator { push(peaks: Peak[]): void; readonly cents: number | null }  // -50..50
```

- [ ] **Step 1: Write failing tests:**
  - A pure 443.7 Hz tone is measured within 0.5 Hz (Hann window, 4096 points, 22.05 kHz).
  - `SteadyPeaks` keeps a held tone and drops a 1-frame noise burst.
  - Synthetic chords detuned by -40, -20, 0, 20 and 40 cents are estimated within 3 cents.
  - A 50-cent detune gives either +50 or -50 within 3 cents, never near 0.
  - `cents` is null before 1 s of tonal sound.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Peaks: quadratic interpolation on the log spectrum (ASAS Lec 4). Steadiness: nearest-peak linking between frames (ASAS Lec 7). Tuning: amplitude-weighted circular mean of each peak's distance from the nearest semitone, for peaks from 110 to 2000 Hz.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 10: Model input features

**Files:** Create `src/analysis/cqt.ts`; extend `tools/make_fixtures.py`. Test: `tests/analysis/cqt.test.ts`

**Interfaces — Produces:**

```ts
export const CQT_BINS = 252, CQT_HOP = 512, CQT_SR = 22050;
export class StreamingCqt {
  constructor(tuningCents: number);
  push(x: Float32Array): void;
  window(frames: number): { data: Float32Array; frames: number; firstFrame: number };  // row-major [frames, 252]
}
```

- [ ] **Step 1: Extend the fixtures** with `features()` from Task 3 for three 10 s excerpts: tuning 0, tuning +30 cents, and one full-band song from `audio/`. The full-band fixture stays in `audio/`, uncommitted; its test is skipped when the file is absent.
- [ ] **Step 2: Write failing tests:**
  - Correlation with librosa is >= 0.999 per excerpt.
  - Fed to the model, both versions give the same triad on >= 99% of frames. This is the test that matters, because small feature errors can still flip chords.
  - 0.25 s of new audio takes <= 60 ms, including recomputing frames near the live edge.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4: Implement.** 36 bins per octave from C1 (32.70 Hz, shifted by the tuning), Hann window, librosa's magnitude scaling, sparse frequency-domain kernels, with lower octaves computed on downsampled audio. The lowest filter is about 1.6 s long, so recompute the last 0.8 s of frames on each update. Rebuild the kernels only when tuning moves by more than 10 cents.
- [ ] **Step 5:** Run. Expected: PASS. Commit.

### Task 11: Chord model wrapper

**Files:** Create `src/model/lvcModel.ts`; extend `tools/make_fixtures.py`. Test: `tests/model/lvcModel.test.ts`

**Interfaces — Produces:**

```ts
export interface ModelFrames {          // probabilities, row-major per frame
  frames: number;
  triad: Float32Array;       // 73: none, then maj, min, sus4, sus2, dim, aug x 12 roots from C
  bass: Float32Array;        // 13: none, then C..B
  seventh: Float32Array;     // 4: none, maj7, b7, bb7
  ninth: Float32Array;       // 4: none, 9, #9, b9
  eleventh: Float32Array;    // 3: none, 11, #11
  thirteenth: Float32Array;  // 3: none, 13, b13
}
export interface ChordModel { run(cqt: Float32Array, frames: number): Promise<ModelFrames> }
export function loadLvcModel(url: string): Promise<ChordModel>;
export class AveragedModel implements ChordModel { constructor(parts: ChordModel[]) }   // the full model: five networks at once, one per worker
export class AdaptiveModel implements ChordModel {       // full first, small once it is too slow
  constructor(full: ChordModel, small: ChordModel, limitMs?: number);   // default 250
  readonly usingSmall: boolean;
  reset(): void;                                          // back to full, for a new song
  run(cqt: Float32Array, frames: number): Promise<ModelFrames>;
}
```

- [ ] **Step 1: Write failing tests:** every output matches Python onnxruntime within 1e-3 on one fixture; each head sums to 1 per frame within 1e-4; an input whose length is not `frames * 252` throws. `AdaptiveModel`: starts on the full model; moves to the small one when the median of the last 5 runs exceeds the limit; one slow run alone does not move it; never moves back until `reset()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** using the names in `docs/results/model-io.md`. Apply softmax only if that file says outputs are raw scores. WASM with one thread; `tools/split_model.py` makes the five files.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 12: Chord decoding and slash decision

**Files:** Create `src/analysis/{chordSpace,viterbi,bass,slash}.ts`. Test: one test file for each.

**Interfaces:**
- Consumes: `ModelFrames`, `ChromaFrame`, `Peak`, `ChordLabel`.
- Produces:

```ts
export const STATES: ({ root: number; quality: Quality } | null)[];  // 265: null, then 22 qualities x 12
export function scoreFrames(m: ModelFrames): Float32Array;           // log scores [frames, 265]
export function viterbi(s: Float32Array, k: number, switchPenalty: number, firstState?: number): Int32Array;
export class BassReader { constructor(sr: number); push(x: Float32Array): { t: number; bass: Float32Array }[] } // 12 values, sum 1, or all 0
export function decideBass(root: number, quality: Quality, model: Float32Array, dsp: Float32Array, durSec: number): number;  // model: 13 values as in ModelFrames; dsp: 12
export function renameByBass(c: ChordLabel): ChordLabel;
export function refineFlatFive(q: Quality, root: number, chromaLin: Float32Array): Quality;
```

- [ ] **Step 1: Write failing tests.**
  - `chordSpace`: a frame with probability 0.9 on each part of a recipe below scores highest for that quality, for all 22 x 12 states.
  - `viterbi`: matches P6's `viterbi(S, 20, 0.95)` on fixture scores with `s = 20 * S` and `switchPenalty = log(0.95) - log(0.05 / 36)`; `firstState` forces the start.
  - `bass`: synthetic bass notes E1 to B2 under a triad give the right note in >= 95% of frames; still right with the fundamental at 0.1 of the 2nd harmonic; >= 85% with white noise at 0 dB; silence gives all zeros.
  - `decideBass`:

| Case | Result |
|---|---|
| G, both readers 0.8 on B | B |
| G, model 0.8 on B, DSP 0.8 on D | G |
| G, both 0.45 on B | G |
| C, both 0.6 on F (unusual bass) | C |
| C, both 0.8 on F | F |
| G, both 0.8 on B, lasting 0.3 s | G |

  - `renameByBass`: Am7 over C becomes C6; C6 over A becomes Am7; Csus2 over G becomes Gsus4; Csus4 over F becomes Fsus2; Caug over E becomes Eaug; G over B is unchanged.
  - `refineFlatFive`: C7 with the b5 at twice the 5th becomes `7b5`; with equal levels it stays `7`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** A state's score is the sum of log probabilities of its parts. Anything not listed is "none".

| Quality | Triad | Other parts |
|---|---|---|
| maj, min, sus2, sus4, dim, aug | same | |
| 7, m7 | maj, min | b7 |
| maj7 | maj | maj7 |
| 6 / add9 | maj | 13 / 9 |
| m7b5 / dim7 | dim | b7 / bb7 |
| 7sus4 / 7#5 | sus4 / aug | b7 |
| 9 / maj9 / m9 | maj / maj / min | b7 / maj7 / b7, and 9 |
| 7b9 / 7#9 | maj | b7, and b9 / #9 |
| 11 | maj | b7, 9, 11 |
| 13 | maj | b7, 9, 13, and the better of 11 or none |

  `BassReader`: 0.6 s Hann window, new frame every 0.1 s, steady peaks only, each candidate from 41 to 250 Hz scored by summing its first 4 harmonics weighted 0.8^(h-1). A candidate needs energy at its own frequency or in at least two harmonics.

  `decideBass`: average the two readers. Show the slash only if both name the same note, it is not the root, the chord has lasted 0.4 s, and the average passes: at least 0.50 and 0.20 above the root for chord notes, the 2nd and the b7th; at least 0.65 and 0.35 above the root otherwise. Keep the thresholds as named constants; Task 17 tunes them.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 13: Streaming engine

**Files:** Create `src/analysis/engine.ts`. Test: `tests/analysis/engine.test.ts`

**Interfaces:**
- Consumes: everything in Tasks 5 and 8-12, plus `WINDOW_S` from Task 3.
- Produces:

```ts
export interface ChordEvent { id: number; startSec: number; label: ChordLabel | null; revised: boolean }
export class ChordEngine {
  constructor(model: ChordModel);
  push(x: Float32Array): void;              // 22.05 kHz mono
  update(): Promise<ChordEvent[]>;          // call every 0.25 s; times count from the last reset
  reset(): void;
  readonly key: Key | null;
}
```

- [ ] **Step 1: Write failing tests** with a fake model that returns scripted probabilities:
  - C, G/B, Am, F gives four events with the right labels, each start within 0.1 s.
  - Every event is returned by an `update()` no later than 1.45 s of audio after the chord starts (1.2 s look-ahead plus one 0.25 s step).
  - G whose bass evidence arrives late gives `G`, then one revised `G/B` with the same `id`, and never a third version.
  - Audio below -55 dBFS gives `null`, whatever the model says.
  - `reset()` during an `update()` discards that update's events.
  - Three simulated hours keep every internal buffer at or below its size after one minute.
  - Real model: a synthesised C, G/B, Am, F progression with bass, 2 s per chord, gives those four names. If this fails while the scripted tests pass, record it and carry on: the synthetic sound may be unlike the model's training music. Task 17 decides.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Each update decodes the whole window with Viterbi (switch penalty 30.0, the model authors' value), started from the state already committed at the window's first frame. It then commits only frames older than 1.2 s.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 14: Tempo, beats and time signature

**Files:** Create `src/analysis/{onsets,rhythm}.ts`; modify `engine.ts`. Test: `tests/analysis/{onsets,rhythm}.test.ts`

**Interfaces:**
- Consumes: `rfftMag`, `ChordEvent`, `BassReader` output.
- Produces:

```ts
export interface Meter { beats: number; unit: 4 | 8 }                     // 3/4, 4/4, 5/4, 7/4, 6/8, 7/8, 9/8, 12/8
export interface BarPosition { bar: number; beat: number }                // beat is fractional, 0 = first beat
export class OnsetCurve { constructor(sr: number); push(x: Float32Array): Float32Array }   // 100 values a second
export class RhythmTracker {
  constructor(sr: number);
  push(x: Float32Array): void;
  noteChordChange(sec: number, strength: number): void;
  readonly bpm: number | null;            // null = not certain
  readonly meter: Meter | null;
  positionAt(sec: number): BarPosition | null;
  reset(): void;
}
```

- [ ] **Step 1: Write failing tests** on synthetic drums, bass and chords:
  - Steady 60, 92, 120 and 180 BPM: within 1% after 6 s.
  - 100 to 130 BPM over 30 s: 95% of beats within 70 ms.
  - Tempo swinging by 8% every 10 s: 90% of beats within 70 ms.
  - Jump from 90 to 140 BPM: right again within 6 s, and `positionAt` is null while lost.
  - 4/4, 3/4, 6/8, 5/4, 7/8, 9/8 and 12/8 with a marked first beat: right within 4 bars. 9/8 is not read as 3/4 when the eighths are played.
  - A song starting with a one-beat pickup: `bar` is 0 for the pickup and 1 from the first full bar.
  - 4/4 changing to 3/4: right within 3 bars of the change, and no flicker between the two.
  - One odd bar inside 4/4 does not change the signature.
  - 4/4, then four bars of 7/4 on one held chord, then 4/4, at 152 BPM: 7 is recognised before the third 7-beat bar ends, 4/4 within 3 bars of its return, and all four bars are 7 beats long in the corrected chart.
  - Real song, skipped when the file is absent: `audio/GMS Live - Nyanyian Kemenangan.mp3` reads about 60 BPM before 1:08 and 152 BPM after 1:20, and 7 beats a bar between about 3:51 and 4:02.
  - Four chords in two beats, at 0, 0.5, 1 and 1.5: `positionAt` is within 0.06 of each. Chords at 0.25 and 1.75 are not pulled to a beat.
  - A held pad with no onsets, and silence: `bpm` and `meter` are null.
  - Three simulated hours keep every buffer bounded.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** as the spec's "Tempo and time signature" section describes: log-compressed spectral rise; a Fourier transform of the onset curve over 6 s, tempo from the phase change between frames; a Viterbi tracker over position in the bar, tempo and signature; linear interpolation between beats. Tempo range 50-210 BPM, preferring 70-160.
- [ ] **Step 4:** Run. Expected: PASS. Check that rhythm adds at most 20 ms to each update. Commit.

### Task 15: Key over time

**Files:** Create `src/analysis/keyTracker.ts`; modify `engine.ts`. Test: `tests/analysis/keyTracker.test.ts`

**Interfaces:**
- Consumes: `Key`, `ChordLabel`, `ChromaFrame`.
- Produces:

```ts
export interface KeyReading { signature: number; key: Key | null }        // signature: sharps positive, flats negative; key null = mode uncertain
export class KeyTracker {
  push(label: ChordLabel | null, durSec: number, chromaSum: Float32Array): void;
  readonly current: KeyReading | null;
  reset(): void;
}
export function formatKey(k: KeyReading): string;    // "G major, 1\u266F", "1\u266F", "C major"
```

- [ ] **Step 1: Write failing tests:**
  - G, C, D, Em over 20 s gives signature 1.
  - All 12 major and 12 minor keys, from I-IV-V-I and i-iv-V-i, give the right signature.
  - C major moving up to D major changes within 12 s, once.
  - One borrowed chord (Fm in C major) does not change the key.
  - Am, F, C, G gives signature 0; if the mode is uncertain, `key` is null and the text shows only the signature.
  - After the key becomes F major, A# is written Bb.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** as a 24-state tracker with a switching cost, combining how well each chord fits a key with Task 5's profile correlation over the last 20 s. A change needs 8 s of evidence.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 16: Worker, timing, panel and both views

**Files:**
- Create: `src/extension/{worker,scheduler,panel,nowView,chartView,chartLayout,panelDrag}.ts`, `src/extension/panel.css`, `src/extension/fonts/` (Charter Bold and its licence); modify `offscreen.ts`, `pageScript.ts`
- Test: `tests/extension/{scheduler,panel,chartLayout}.test.ts`

**Interfaces:**
- Consumes: `RhythmTracker`, `KeyTracker`, `ChordEngine`, `Resampler`, `DelayLine.playedFrames`, `Session.epoch`, `Msg`.
- Produces:

```ts
export class Scheduler {        // releases each chord when its audio reaches the speakers
  add(epoch: number, e: ChordEvent): void;
  due(epoch: number, playedSec: number): ChordEvent[];
  upcoming(epoch: number, playedSec: number, count: number): ChordEvent[];   // only what is already known
}
export class Panel {
  mount(doc: Document): void; showChord(c: ChordParts | null): void; showStatus(s: Status, site: string): void; unmount(): void;
}
```

- [ ] **Step 1:** Load the panel skills listed in Global Constraints. Build from `design/panel-mockup.html`, with any changes Chris asked for.
- [ ] **Step 2: Write failing tests:**
  - An event at 10.0 s is not due at `playedSec` 9.99 and is due at 10.0.
  - After 20 epoch changes in one second, `due` returns nothing from an earlier epoch.
  - A revision arriving after its chord was shown is due immediately.
  - Panel text: listening is `Listening ahead...`; no harmony is `N.C.`; blocked is `Can't capture audio from <site>. Normal playback restored.`; slow is `Falling behind`.
  - Now view: previous, current, next and next but one fill the four slots; unknown ones are blank, never guessed.
  - Chart layout is a pure function from chords, beats and signature to cells: `C . . C/E`; chords at 0 and 0.5 in one beat share one line; chords at 0.25 or 0.75 get two lines; swung offbeats (0.6-0.7) are written as eighths; a chord held over a bar line shows dots in the next bar; 6/8, 9/8 and 12/8 group three eighths under one line; a pickup bar is only as long as its beats; a signature change starts a new bar with the right number of beats.
  - The highlight changes at the chord's exact time, not its written position.
  - Switching views keeps the current chord and place, and is remembered.
  - Jazz qualities are shown in standard form: G13 appears as `G7`.
  - A chord change starts no animation or transition: `chordElement.getAnimations()` is empty straight after `showChord`.
  - The panel stays 480 x 196 px in both views, no text goes below 12 px, and nothing overflows it, for `F#m7b5/C#`, `Bbmaj7/Ab`, `G#m7b5/D#`, `Ebadd9/Bb` and `N.C.`
  - The current chord has no live region, so screen readers are not flooded; status messages use `role="status"`.
  - Drag: the panel keeps its grab offset; grabbing it while it is still moving stops it where it is; it always comes to rest at least 16 px inside the window, including after a window resize.
  - With reduced motion, the panel moves to its resting place without a spring.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4: Implement.** The worker averages the channels to mono, resamples and updates every 0.25 s. Send status `slow` when p95 of the last 20 updates exceeds 0.35 s, and `playing` once it recovers. The panel sits in a shadow root so page styles cannot affect it, and can be dragged.
- [ ] **Step 5:** Run. Expected: PASS.
- [ ] **Step 6:** Run the `review-animations` checklist on the panel and fix every block. Play motion at 5x slower in DevTools and look for jumps.
- [ ] **Step 7: Check in Chrome** on YouTube and Spotify, in light and dark page themes and in full screen: chords change with the sound; pausing freezes them; skipping shows `Listening ahead...`; blocking the worker for 5 s in DevTools leaves the sound unbroken.
- [ ] **Step 8:** Commit.

### Task 17: Accuracy on real songs

**Files:** Create `tools/{run_engine.ts,score.py,test_score.py,make_synthetic.py}`, `docs/results/stage-1-accuracy.md`

**Interfaces:** Label files are CSV with the header `start_s,end_s,chord`, chords written as the panel shows them (`G/B`, `N.C.`). Where more than one name is right, list them all with a bar between: `B|Bsus4`. Any of them scores as correct.

- [ ] **Step 1:** Chris labels 15 excerpts of about 60 s from 15 different songs: 5 in `audio/tuning/`, 10 in `audio/heldout/`, several with real slash chords. For each he also notes tempo, time signature and key. Include at least one tempo change, one signature change and one key change.
- [ ] **Step 2: Write failing tests for `score.py`** on a hand-made pair of label files where the right answers are: root and major/minor 75%; shown slashes right 50%; real slashes found 100%. A file with no slashes reports `n/a`, not 0 or 100.
- [ ] **Step 3:** Run. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 4:** Write `make_synthetic.py`: mixes with bass, chords and noise drums covering all 23 qualities on 12 roots, and all 12 bass notes under C major and A minor. Score and report them by quality and bass interval. No target, because synthetic sound differs from real music.
- [ ] **Step 5:** Tune only the named constants (slash thresholds, switch penalty, b5 ratio, silence gate), and only on the 5 tuning excerpts. Record each change.
- [ ] **Step 6:** Run the 10 held-out excerpts **once**.

| Measure | Target |
|---|---|
| Root and major/minor correct, by time | 80% |
| Shown slash chords that are right | 80% |
| Real slash chords that are found | 60% |
| Tempo within 4%, by excerpt | 80% |
| Time signature right, by excerpt | 80% |
| Key signature right, by excerpt | 80% |

- [ ] **Step 7:** Play music for 30 minutes and count audio gaps. Target: 0.
- [ ] **Step 8:** Write up the results, including misses and the most common mistakes. Commit. **Stop for Chris** before planning stages 2-5.

### Task 18: Live transpose (do this after Task 16, before Task 17)

**Files:** Create `src/analysis/transpose.ts`, `src/audio/pitchShift.ts`; modify `offscreen.ts`, `messages.ts`, the panel and `tools/build.mjs`. Test: `tests/analysis/transpose.test.ts`, `tests/audio/pitchShift.test.ts`

**Interfaces — Produces:**

```ts
export function transposeChord(c: ChordLabel | null, semitones: number): ChordLabel | null;
export function transposeKey(k: KeyReading, semitones: number): KeyReading;
// FromPage gains: { type: 'transpose'; semitones: number }   whole numbers, -12..12
```

- [ ] **Step 1: Write failing tests:**
  - G/B up 2 is A/C#; C6 down 1 is B6; N.C. stays N.C.; +12 and -12 give the same names as 0.
  - G major (1#) up 3 is Bb major (2 flats), and its chords are then spelled with flats.
  - A 440 Hz tone shifted by -12, -5, +3 and +12 comes out within 5 cents of the target, at the same length, within 1 dB.
  - A three-note chord keeps all three notes at every shift from -12 to +12.
  - At 0 the output equals the input exactly.
  - Changing the setting while playing makes no gap and no step larger than the music's own.
  - Values outside -12 to 12, or not whole, are clamped and rounded.
- [ ] **Step 2:** Run. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Chord timing allows for the shifter's own delay, so chords still change with the sound.
- [ ] **Step 4:** Check by ear in Chrome with Chris at +2, -5 and +12. Commit.
