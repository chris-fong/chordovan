# Chord extension: design

Date: 2026-12-28. Status: approved by Chris 2026-12-28. Rhythm, key display and the two chord views were requested by Chris later that day; their details below were approved by Chris on 2026-12-28 with the decision to build.

Markers: **[Chris]** = decided by Chris. **[Call]** = my proposal, open to change. **[Test]** = unproven, must be tested first.

## 1. Intent

A free browser extension that shows the chords of whatever full-band music is playing in the browser.

Why: Chord AI puts advanced chords behind a paywall and shows `G` when `G/B` is played.

## 2. Goals

- Correct slash chords: `G/B`, not `G`. **[Chris]**
- Chords appear on time on the first listen: the whole song is read first, in seconds. **[Chris, 2026-12-28]** Where that is impossible, playback is buffered by 4 s.
- Charts are saved per song, so a replay shows a synced timeline with upcoming chords. **[Chris]**
- Works on browser music streaming sites such as YouTube and Spotify. **[Chris]**
- Chords are simple by default (D, Em, slash bass included); a switch shows them in full (Dmaj9, Em7, m7♭5, 7♯5). Another shows numbers in the key instead of letters, off by default. **[Chris, 2026-12-28]**
- A play-along metronome with volume and count-in, accented on beat 1. **[Chris, 2026-12-28]**
- Free, public, all analysis on the user's computer. **[Chris]**
- Tempo and time signature, robust to both changing mid-song. **[Chris]**
- Key signature, following key changes. **[Chris]**
- Chords land on beats, eighths or sixteenths, nothing finer. **[Chris, 2026-12-28, in place of no rounding]** Syncopated chords keep their eighth or sixteenth.
- Tempo, time signature and key are judged by the whole song, not by the moment. **[Chris, 2026-12-28]** Where a song can only be followed live, that is everything heard so far plus the 4 s ahead.
- Works on all or most mainstream streaming sites, including Google Drive. **[Chris, 2026-12-28]**
- Two chord views with a toggle: Now and Chart. **[Chris]**
- Live transpose from -12 to +12 semitones, for both the sound and the chords. **[Chris, 2026-12-28]**

### Non-goals

- Microphone or instrument input, accounts, servers, shared chart library.
- Capo, chord diagrams, export, editing chords. **[Call]** Not in version 1.
- Downloading or storing audio.

### Anti-goals

- Confidently showing wrong slash chords. A missing `/B` is better than an invented one. **[Call]**
- Audio leaving the computer.
- Any paid tier.

## 3. Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| Pretrained model + own DSP | Best odds on full mixes; most parts | **Picked by Chris** |
| Own DSP only (extend P6) | Small, no model licence questions; weaker with vocals and drums | Fallback if the model fails section 9 |
| Train own model | Most control; slow, labelled audio is hard to get legally | Rejected for version 1 |

## 4. What the user sees

Clicking the toolbar button starts it on the current tab. A small draggable panel appears on the page. **[Call]** On-page panel, because it works in both Chrome and Firefox.

**Now view:** previous chord (smallest, dimmed), current chord (large, in colour), next chord (medium, dimmed), next but one (smallest, dimmed). Below it, one bar with a tick per beat, a dot where each chord really changes, and a moving line.

    +--------------------------------------------------+
    | G major, 1#    q 92    4/4      [Now|Chart]   x  |
    |                                                  |
    | G       G/B                 C           Am7      |
    | o----:----|----:----o----:----|----:----         |
    +--------------------------------------------------+

**Chart view:** number notation (not angka) as in Chris's hymn example, with chords in place of melody numbers. A dot is a held beat. A line above groups chords inside one beat: one line for eighths, two for sixteenths.

    | G  .  .  .  | G/B .  C  .  |
    | Am7 .  .  . | Dsus4 . D7 . |
                    ____
    | C  .  .  Am G | F  .  .  . |

- In 6/8, 9/8 and 12/8, every three eighths sit under one line: `| D . .  . . .  A/C# . . |` with a line over each group.
- A song that starts before the first full bar gets a short pickup bar.
- `N.C.` marks a stretch without a chord. The hymn's `0` is not used, because it could be read as a chord name.
- Written positions go to the nearest eighth or sixteenth so the chart can be read. The highlight still moves at the exact time.
- On a first listen the chart writes itself as the song plays. It needs no preview.
- The chosen view is remembered.

States:

| State | Panel shows |
|---|---|
| A new song | "Analyzing..." with a line that fills as it goes; the player rests |
| An advert | "Waiting for the advert to end" |
| YouTube page opened before the extension was installed | Asks to refresh the page once |
| Following live: start, or after a skip | "Listening ahead..." for about 4 s, no sound |
| Playing | The chosen view, key, tempo and time signature |
| No harmony (drums, speech, silence) | `N.C.` |
| Tempo, time signature or key not certain | That item is left blank, not guessed. With no beat, the Now view hides the bar and the Chart view asks for a steady beat |
| Paused | Chord frozen |
| Audio cannot be captured | Plain message naming the site; normal playback restored |
| Chords cannot be read (a network fails) | "Couldn't read the chords. The sound carries on." |
| Computer too slow | "Falling behind", chords may be late; sound never stutters |

**The whole song is read before it plays. [Chris, 2026-12-28, in place of a 4 s delay]** Turning chords on rests the player, reads the song from end to end, and then goes on from where it was. After that nothing is delayed: the tab plays its own sound, and the panel follows the player's clock, skips included. Measured: 4 to 6 s to load a song of 4 to 6 minutes from YouTube, about 7 s to read it. A song read before is there at once. When the next video starts, it is read the same way.

Where a page does not hand over its sound (Spotify and others with copy protection, live streams, anything over 20 minutes), the extension follows live, 4 s behind, as before. There the picture runs 4 s ahead of the sound, and tempo and time signature are less certain.

Adverts play as always and are never skipped or read. If one comes first, the panel waits for it to end.

### Look and motion

Working reference: `design/panel-mockup.html`. Main rules, chosen by Chris: `emil-design-eng`, `apple-design`, `animate`. Supporting: `gestures`, `break-ui`, `animation-performance`, `review-animations`. Palette delegated to me by Chris: the inside of a piano.

| Colour | Hex | Used for |
|---|---|---|
| Felt | `#5b1a2b` | Panel |
| Rosewood | `#8a3a4c` | Edge, progress track |
| Ivory | `#f5ecdc` | Chord |
| Brass | `#e6b660` | Slash and bass note, place in the bar, progress line. Nothing else |
| Rose | `#dfbcbc` | Previous chord, status |
| Ebony | `#1d0910` | Shadow, view switch |

- **Signature:** the bass note sits lower than the chord, in brass, after a drawn slash. It is the one thing this extension shows that others miss.
- **Type:** chords in bold Charis SIL, the freely licensed form of Charter, like engraved sheet music, with real sharp and flat signs. Everything else in the system font.
- **Chord changes are never animated.** They happen every second or two and must land exactly with the sound.
- The panel opens from the toolbar corner in 200 ms and closes the same way in 150 ms.
- "Listening ahead..." shows a line that fills in exactly 4 s, because that is the real wait.
- Dragging follows the pointer exactly, carries momentum, resists at the edges, and can be caught mid-movement.
- The panel is 512 x 196 px in both views and never changes size. Long chords shrink to fit.
- The view switch slides in 160 ms. The views themselves swap at once.
- Solid, not see-through: a blur over moving video hurts legibility and uses the graphics power the chord model needs.
- Nothing started from the keyboard is animated: Escape, pausing, full screen. The entrance plays once, when the panel opens.
- Following views settle in about a quarter second; from further than one view away they jump close first and glide the rest.
- Reduced motion removes scaling and springs but keeps fades and the progress line. High contrast is supported.


## 5. Chord names

**Standard set [Chris]:** maj, min, 7, maj7, m7, sus2, sus4, add9, 6, dim, aug, m7b5, each with any slash bass.

**Jazz switch adds [Chris]:** 9, maj9, m9, 11, 13, 7b9, 7#9, 7b5, 7#5. **[Call]** Also dim7 and 7sus4, because the model already outputs them.

When the switch is off, richer results reduce to the nearest standard name: 9, 11, 13 and altered to 7; maj9 to maj7; m9 to m7; dim7 to dim; 7sus4 to sus4. Both versions are saved, so the switch takes effect instantly on saved songs.

Who detects what:

| Item | Source |
|---|---|
| Root, triad, sevenths, sus, 6, add9, 9/11/13, 7b9, 7#9, 7#5 | Model's raw outputs |
| 7b5 | DSP, on top of the model's dominant 7 |
| Slash bass | DSP bass reading plus the model's bass output (all 12 notes) |

Revised 2026-12-28 after approval: the model's source shows its raw outputs cover any bass note, 6, add9, b9 and #9. The earlier limits came from its default naming list, which this design does not use. How accurate the rarer outputs are is unknown.

**Slash rule: the lowest note playing is the bass, put to a weighted vote, because bass players move about. [Chris, 2026-12-28]**
1. The DSP reader scores every note from E1 to B3 by its first five harmonics on a log scale, with a small preference for lower notes, 20 times a second.
2. Chord and bass are read together: the best path through every chord over every bass, weighing the model's chord, the model's bass and the DSP reader. Neither bass reader can veto the other.
3. The root costs nothing, notes of the chord a little, the 2nd and 7ths a little more, other notes most.
4. **The vote:** while one chord is held, each bass note counts for as long as it lasts, the one the chord starts on counts double, and the root a little extra. The winner names the whole chord. A bass that stays for 1.5 s keeps its own name (`A`, then `A/C#`). A name already heard is not taken back.
5. Changing chord needs less proof on a beat, but may happen anywhere. Anything shorter than 0.25 s is not shown.

Measured on "Kau 1, 2, 3..." against Chris's score, bars 39-148, not used for tuning: root 79%, root and bass 72%, slash chords exactly right 48%, false slashes 2%. Without the vote: 69%, 43%, 4%. With the first rule: 59%, 7%, 0%.

**Same notes, two names [Call]:** choose the name whose root is the bass. A-C-E-G over A is `Am7`; over C it is `C6`.

**Sharps and flats [Call]:** spelled from the estimated key (`Bb` in F major, not `A#`). Until a key is known, use C#, Eb, F#, Ab, Bb.

## 6. How it works

    tab audio -> capture -> 4 s buffer -> speakers
                    |
                    +-> 22.05 kHz mono -> tuning estimate
                                             |
                              +--------------+--------------+
                              v                             v
                        chord model                 bass + chroma DSP
                              +--------------+--------------+
                                             v
                              combine -> smooth -> name -> panel + saved chart

### Capture

- **Chrome:** tab capture into a hidden extension page, which plays the delayed sound. It works on any tab, started by the toolbar click.
- **Firefox:** no tab capture exists. The extension taps the page's own player. YouTube and YouTube Music only; Spotify is expected to be silent and shows the "cannot be captured" message.
- One tab at a time.

### Reading a song whole

- **YouTube, YouTube Music:** a small script in the page keeps a copy, in memory, of the sound the player loads, and lets the player load the rest by skipping to each missing part. No extra requests, nothing saved, no copy protection touched. It has to be there from the page's start, hence the permission for these two sites. The pieces are put in order by their own time stamps. **[Call]**
- **Pages with a plain sound file:** the file is loaded once more and decoded.
- Beats and tuning are found first over the whole song, then the chords in 10 s windows, then bars, key and time signature with all chords known.
- Transposing captures the tab and plays it through the pitch shift, about 0.15 s late; the panel allows for that. At 0 the tab plays by itself.

### Buffer (live only)

- A ring buffer, not a fixed delay, because pausing must freeze it. Otherwise 4 s of music would play after pause and be lost on resume.
- Pause: fade out quickly, freeze. Resume: continue from the same sample. Skip or seek: empty and refill.
- On sites where the extension cannot see pause and seek, the last 4 s play out after a pause.

### Timing budget

Every chord must be ready 1.8 s after it is heard by the extension, which leaves 2.2 s of preview.

| Part | Limit |
|---|---|
| Wait for the next analysis run | 0.25 s |
| Analysis | 0.35 s (95th percentile) |
| Audio after the chord change available to the analysis | 1.2 s |

### Model [Test]

- **First candidate:** Music X Lab ISMIR 2019 large-vocabulary model, ONNX conversion, about 9 MB, MIT. Separate outputs for triad, bass, 7th, 9th, 11th and 13th.
- **Concern:** it was built to read whole songs in both directions, and combines five networks. A packaged version claims only 2-5x real time on CPU. Re-reading 10 s of audio four times a second needs far more. Options to test: GPU, one network instead of five, or keeping the forward state and recomputing only the recent part.
- **Second candidate:** ChordMini ChordNet, about 17 MB, MIT, already demonstrated on WebGPU. Its bass support is not documented, so slash chords would rest on the DSP.
- **Two sizes ship [Chris, 2026-12-28]:** the full model (five networks averaged) by default, and one of those networks (1.9 MB, 5x faster, slightly less accurate). When updates run too slowly for 3 s on end, or the full model fails, the extension moves to the small one by itself. It tries the full one again after a minute, then less and less often, and at once after a skip. "Falling behind" shows only if the small one is also too slow.
- The model ships inside the extension. Nothing is downloaded at run time.

### DSP

Ported from P6 (`Final_Project/P6/code/chordcore.py`, `online.py`) to TypeScript. The port is checked against P6's Python output on the same audio.

| Part | Exists in P6 | New work | Course basis |
|---|---|---|---|
| Streaming STFT and chroma | Yes | Port | ASAS Lec 1 |
| Online Viterbi smoothing | Yes | Port, new chord states | P6 |
| Silence gate | Yes | Port, re-tune for streamed music | DSP Lab 11 |
| Tuning correction | Only accepts a known offset | Estimate it from interpolated spectral peaks | ASAS Lec 4 |
| Bass reading | No, P6 starts at 110 Hz | 41-250 Hz band, about 0.4-0.75 s window, using harmonics to separate low notes | ASAS Lec 4 |
| Drum reduction | No | Keep steady sinusoids, drop the noise-like residual | ASAS Lec 4, 7 |
| Resampling to 22.05 kHz | No | Low-pass FIR, then resample | I2DSP HW1, HW4 |

Low E and F are 2.45 Hz apart, so separating them needs roughly 1/2.45 = 0.4 s of sound. This is why bass gets a longer window than chord changes.

### Tempo and time signature

Built from our own DSP. **[Call]**

1. Note onsets come from the frame-to-frame rise in the spectrum.
2. **Poll [Chris]:** every 8 s stretch of the song votes for the tempos at which it repeats itself.
3. **Lock [Chris]:** the best path of beats through the whole song, where tempos with votes are cheap, drifting a little is cheap, and changing tempo needs a stretch that keeps fitting another one better. Quiet stretches are counted through. Beat times then follow the players, so a live band's small swings do not break the lock, but jumping to another place in the beat costs a lot: a verse played off the beat must not drag the count with it. The song is then cut into as few stretches of one tempo as still fit. Each stretch is run again at exact tempos, a quarter of a beat a minute apart, on a stiff grid; the best fit is the tempo. **[Chris]** It shows as a whole number, only once it clearly beats every other tempo: about 11 s into a first listen on average, at once on a replay. Until then the place is empty rather than a guess.
4. Time signatures: 3/4, 4/4, 5/4, 7/4, 6/8, 7/8, 9/8 and 12/8. In 6/8, 9/8 and 12/8 the tempo counts dotted quarters. Chord changes, bass notes and low drums mark the first beat. So does how strongly the music repeats at each bar length, which found the 7-beat interlude in Test 3 even though its chord never changes. The song is polled for its usual signature first and then read again with that as home: hard to leave, easy to return to. Beat 1 is locked the same way: chords that come early for eight bars do not move it. Each bar is compared with those before and after it. Measured on the whole song: beat 1 right on 100% of "Kau 1, 2, 3..." (61% before), and the four bars of 7/4 in "Nyanyian Kemenangan" found at 231.5-242.5 s (true 231.3-242.3), with no other change. Following live, beat 1 is right about 90% of the time and brief wrong signatures still happen.
5. Between beats, time is found by **linear interpolation** (ASAS Lec 3), and every chord goes to a beat, an eighth or a sixteenth. Chord changes are read to within about 45 ms, half a sixteenth at 160, so the nearest place is not good enough: distance is weighed against how rare changes are there. Of two chords on one place, the longer stays. Measured on Kau: 177 of 189 changes on a beat, where the score has them all; 127 before.

Known limits: half and double tempo can be confused, which Chris accepts (80 as 160); free-time passages show no tempo; following live, a signature change is recognised a few bars late.

Fallback if targets are missed: BeatNet, a small network built for live beat and metre tracking. Its weights' licence is not confirmed.

### Key

- The best path through 24 keys over the whole song so far, fed by the recognised chords and pitch content. What comes later settles what came before.
- A change needs about 6 s' worth of evidence, so a borrowed chord does not flip it. Measured: A to B major found at 184.0 s, score 183.2 s.
- Shown as `G major, 1#`. Relative keys (G major and E minor) share a signature and are easily confused, so when only the signature is certain, only `1#` is shown.
- It also decides sharp or flat spelling. When the key changes, the chords on show are respelled together.

### Tempo and signature changes

**[Chris]** Where the tempo changes, the old one is run on past the change and the new one run back before it, 8 s each way. The change goes to the beat where both together fit best, and a new count that would start between two old beats needs more to show for it. A silent bar is counted at the old tempo. In 24 made-up transitions (soft bars, fills, silence) every change is placed on its exact beat. In a song read whole, labels change on that very beat; they used to wait up to 1.5 s, about a bar.

### Chords from repeats

- Songs come back to their verses and choruses. Every beat is compared with every other a whole number of bars away; where it and the eight beats either side agree, their readings are blended before the chords are decided. Not done when following live.
- Short chords: a change on a beat needs little proof (cost 2, was 6). Of the one-beat chords in the score 76% are found, of those that go there and back (A-B-A) 59%; with no threshold at all the model alone hears 55%, so the rest is misheard, not filtered.
- Our own bass reader is left out here: once rounds are blended the model alone is better.
- What is added to a triad is decided last, from the whole chord in all its rounds: the model's odds for the 7th together with how loud the 7th is.
- Measured on "Kau 1, 2, 3...": root 81 to 85%, root and bass 70 to 75%, slash chords 44 to 51% with 1% false, 7ths and up 34 to 71% with 8% claimed where the score has none (mostly minors the score writes plain). 9ths and 11ths in that score are almost never heard by the model.
- Third in the bass (E/G♯, A/C♯), whole songs only: the model calls the root even where it clearly hears the third, most of all under a loud kick. A plain major chord or a dominant 7th is written over its third when the third reaches 0.29 of the root's share, averaged over the beats of the chord and of its other rounds. The last beat of a chord of two beats or more does not count: there the bass walks to the next chord. Same song: slash chords 54 to 75%, root and bass 77 to 82%, false slashes still 1%. The limit was set on this song; "Nyanyian Kemenangan" is unchanged by it.
- Repeats correct one another only as far as they are the same: where the closest round confirms the chord of a beat, looser ones that hear another chord have no say ("Pilihanku" 0:41: the verse has Bm7 where the chorus has B7). Where even the closest disagrees, the beat was more likely misheard, and all rounds may correct it.
- The bass is also measured in the sound itself, without the model: each low note with the octave above it, by its median over time, so that kick and passing notes count little. Where two notes are more than 6 dB apart the louder one is the bass 98 times in 100. It never decides alone, because bass players walk: letting it overrule the model made every song worse. Put together with the model's hint it decides whether a major chord stands on its third, and where E steps down to E/D inside a chord (both parts at least two beats). A chord is split for a bass on its third only when the next chord's root lies a half step above it (B7, B7/D♯, Em): without that condition C/E and F/A came up that no sheet has.
- Wrong beats against the sheets: "Kau 1, 2, 3..." 79 to 69 of 588, "Puji Tuhan Asik" 82 to 70 of 432, "Pilihanku" 175 to 167 of 981; "Nyanyian Kemenangan" unchanged. "Jadi Pemenang", now on the recording people play: 16 of 377, with 4/4 at 145 throughout and the change from G to A in its place. The second look costs it 5 beats, quick fills near the end, and wins 27 in the other three. Of the beats that differ from the sheets, the recording backs the panel more often than the sheet; the list is in `audio/disputed.md`.
- E, F♯m7(sus4), E/G♯: where the bass climbs through a chord of three beats, one note a beat, every beat is a chord of its own. Over the second the notes of E are the seventh, fourth and fifth of a chord without a third, written as Chris's sheets write it. The last beat is written E/G♯ only if the third is at least 8 dB louder than the root and the model hears it too. A chord that was held before keeps its name.
- D, Dm, A: a major chord turns minor for its last beats where the chord a fourth below follows, the minor third is measured louder than the major one, and the model, over all rounds of the passage, gives the minor chord more than a trace. Without that last condition it came up seven times in "Nyanyian Kemenangan" with nothing to support it.
- A, A11, D: a major chord becomes an 11th for its last beats where the fourth covers the third and the minor seventh the major one on every beat, and the chord a fourth above follows. Measured in the sound, as the model keeps calling it A. It needs clear sound: in "Kau 1, 2, 3..." the A11 of the intro is found, the four in the verses are buried under drums and voices and stay A.
- Augmented chords are written C♯+, as on Chris's sheets. **[Chris]**
- C♯+, F♯m: a major chord is augmented where the raised fifth is measured louder than the plain one, the model gives the augmented chord more than a trace, and the chord a fourth above follows. After A/C♯ it begins where E has gone up to F. In "Kau 1, 2, 3..." it is found at 0:16 and 1:19; at 0:04, 0:28 and 1:31 the sheet has it too, but E sounds there and not F.
- A diminished chord from outside the key is spelled with a sharp, as it leads up a half step (D♯m7♭5 before Em, G♯dim7 before Am). Borrowed major chords keep their flats. **[Chris, 2026-12-29: minor, if possible]**
- Second look at half speed, whole songs only: at 160 BPM the model misses chords of one beat, but hears them when the same sound is played to it at half speed. There it also takes every step of a walking bass for a chord. So the slow look is trusted, beat by beat, only where it hears another harmony (fewer than two notes in common), or a related chord for two beats or more that it is surer of than the first look of its own. The song is shown after the first look, as fast as before; the corrected chart replaces it when the second is done, and only that one is saved.
- Measured with it, beats with the right root and bass: "Kau 1, 2, 3...", with the sheet corrected by Chris's ear in four places, 83 to 87% (one-beat chords 63 to 70 of 104). "Puji Tuhan Asik", not used for tuning and written down from the sheet before the run: 78.9 to 80.8%; only 5 of its 46 slash beats are found, mostly A/E and E/D shown as E. "Pilihanku", not used for tuning either: 80.9 to 81.3%, 18 of 98 slash beats found (10 before); G/D is shown as D and G/B as Bm7.

### Moving about in the song

- **[Chris]** The Now view is a ribbon of every chord, scrolled sideways; the chord being heard is large and always in the same place. The Chart holds every bar, scrolled up and down.
- **[Chris]** Clicking a chord in either view, or a beat's dot in the Chart, takes the song there. Playing, it plays on; paused, it stays paused; with a count-in, it is counted in to that beat.
- Scrolling stops the view following the song. Four seconds after the last scroll it glides back with a spring that never overshoots; paused, it stays. A new chord on the ribbon is never animated; the Chart glides on by a line. **[Call]**
- A press that hardly moves is a click; anything more drags the panel, also when it starts on a chord. Stopping a moving panel is not a click.
- Only for songs read whole. Following live, the views scroll over what has been heard, but cannot move the player.

### Settings

- A gear opens a card under the panel, or above it near the bottom of the window, so the chords stay in view while they change. It grows from the gear in 180 ms and goes back in 120. A click elsewhere, the gear or Escape closes it.
- Metronome on or off, its volume, beats of count-in (off to 16); detailed chords; number notation. All are kept for every page. Defaults: everything off, volume 60%.
- Simple chords are the plain triad with its slash bass; sus, dim and aug keep their name.
- Numbers count from the home note of the key each chord is in, or of its relative major in a minor key, as hymn books do. They do not move when transposed. **[Call]**

### Metronome

- The tempo is a button too: pressing it turns the click on. A knock on wood, higher on beat 1; its overtones fit no key.
- Count-in, in beats **[Chris]**: starting the player makes it wait while they are counted, and the song comes in on the beat it stood on, or the last one before it. The accent stays on the song's own beat 1. Pressing play again skips the count. Only where a song was read whole. Measured: the song comes in within 25 ms of the beat.
- Clicks are planned 0.6 s ahead from the player's position and played by the hidden page, so they are never recorded, delayed or transposed. A skip, pause or change of speed takes back what was planned.
- Beat times are evened out over the eight beats either side within one tempo. Measured: 374 to 378 ms apart at 160.
- The needle in the icon swings with the song itself, without easing. It stands still with reduced motion.

### Live transpose

- A stepper on the panel, -12 to +12 semitones, one at a time, with a tap on the number to return to 0.
- The pitch shift comes after the 4 s buffer, so a change is heard at once. Speed does not change.
- Chords are read from the original sound and renamed, so transposing never affects accuracy. Root, slash bass and key all move, and are respelled for the new key.
- At 0 the sound passes through untouched.
- Saved charts keep the original key. The setting returns to 0 for a new song. **[Call]**
- Pitch shifting: Signalsmith Stretch, MIT, made for full mixes. **[Call]** Fallback: our own phase vocoder (ASAS Lec 2-3).
- Expect some loss of quality beyond about 5 semitones, mostly on drums and vocals.

### Saved charts

- Every song read whole is saved under the site's own name for it, so it opens at once the next time. What a live listen learns is saved too, and recognised by its sound.
- Songs are recognised by their sound, not by a site's song ID: 32 bits for every 46 ms, compared over about 3 s. That is less than the 4 s delay, so a replay is recognised before its first sound is heard. It works on any site, from any place in the song, and after a skip. **[Call]**
- Stored in the browser: fingerprint, the page's title for the song, chords, beats, tempo, time signatures, keys, map version. No audio.
- Parts not yet heard are read live and added on that listen. Where two listens overlap, the clearly longer one stays.
- When the sound stops matching (an advert, the next track), the map is dropped within about two seconds and live reading goes on.
- Not saved: anything unknown shorter than 45 s, and anything in a private window. At most 300 songs; the ones played longest ago go first.
- A new map version makes older maps be learned again.
- The user can delete one song or all of them on the extension's options page.

## 7. Privacy and permissions

- No network requests carry audio, song titles or usage data. No analytics.
- Permissions: tab capture, hidden page, storage, current tab, script access to show the panel on the clicked tab, and and a script on YouTube and YouTube Music pages, which Chrome announces as "read and change your data" on those sites. Elsewhere nothing runs until the toolbar button is clicked.

## 8. Technology

- TypeScript, Manifest V3, onnxruntime-web (WASM, one worker per network, because threads would need an isolation setting that blocks tab capture). **[Call]**
- Analysis runs in a worker, so it cannot interrupt sound.
- Analysis code has no browser dependency, so it can be tested on audio files.
- Chrome first, Firefox second. **[Call]**

## 9. Order of work

### Stage 0: throwaway tests, before anything else

Needs Chris's approval to download the model files (about 9 MB, and 17 MB for the second candidate).

| Test | Pass | If it fails |
|---|---|---|
| Spotify in Chrome | Captured audio is not silent and plays 2 s late | Return to Chris: Spotify is a core requirement |
| Model speed in Chrome | Analysis within 0.35 s, 95th percentile, on Chris's Mac | Second candidate, then own DSP only |
| Model with 1.2 s look-ahead | At most 3 points worse than reading the whole song | Same |

### Later stages

1. Chrome: capture, buffer, live chords with slash bass, panel.
2. Site support for YouTube, YouTube Music and Spotify; saved charts and replay timeline.
3. Jazz switch.
4. Firefox.
5. Store release.

## 10. Checking accuracy

- 15 song excerpts of about 60 s, labelled by ear by Chris: 5 for tuning, 10 held back for the final score. Several must contain real slash chords.
- Excerpts are split by song, and nothing is tuned on the held-back 10 (Lab 12 showed how a leaky split inflates scores).
- Audio files come from recordings Chris already owns.
- Synthetic mixes with known chords cover the rare types and every slash bass.

Release targets on the held-back songs **[Call]**, to be revisited after Stage 0:

| Measure | Target |
|---|---|
| Root and major/minor correct, by time | 80% |
| Shown slash chords that are right | 80% |
| Real slash chords that are found | 60% |

| Tempo within 4%, by excerpt (half or double counted as wrong, but reported) | 80% |
| Time signature right, by excerpt | 80% |
| Key signature right, by excerpt | 80% |

Jazz chords are reported but have no target. Excerpts should include a tempo change, a signature change and a key change.

Other checks: a 30-minute run without audio gaps; pause, seek, next track, tab close and sleep.

## 11. Before public release

- Include MIT notices for the model and runtime.
- The model's training data is not clearly documented. Check again before release.
- If P6 was group work, get the teammates' agreement.
- Write a privacy statement for the stores.

## 12. Left to the builder

File layout, build tool, exact thresholds (from the 5 tuning excerpts), storage format, how each site's song and position are read, message wording.
