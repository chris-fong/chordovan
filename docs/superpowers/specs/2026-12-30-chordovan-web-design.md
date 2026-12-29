# Chordovan: the web version

**Name.** Chordovan: chord + cordovan, the deep burgundy leather the panel's colours come from. Also the repository's name.

**Goal.** The extension is the compact version: chords beside whatever plays. The site is the complete one: a song goes in, and its whole chart comes out, playable, transposable, loopable and printable. Free, public, on the visitor's own computer, on GitHub Pages.

## What a page without a server can and cannot do

GitHub Pages only hands out files, and YouTube, Spotify and the like do not let another site read their sound. So a link is handled by what is possible:

| Given | Without the extension | With it |
|---|---|---|
| Sound file (MP3, WAV, AIFF, FLAC, M4A, OGG...) | Read whole | Read whole |
| Link straight to a sound file | Read whole, if that site allows it | same |
| YouTube link | Share the tab's sound: chords in time, sound 4 s late, chart at the end | Plays here in YouTube's own player, read whole first |
| Spotify and any other link | Share the tab's sound | same |

Considered and dropped: a server that downloads from YouTube (breaks its terms, costs money, sound leaves the computer); reading an embedded player through the tab's own sound (chords would always come late).

Sharing a tab's sound works in Chrome and Edge on a computer. Everywhere else the page says so and offers files.

## Reading

The same code as the extension: FFT over the whole file for tuning, beats and bass, a finer pitch analysis for the five networks, then the second look at half speed. The picture on the timeline is that FFT over time, painted as the reading goes.

## Screen

- **Start:** the headline is written as a slash chord: *Every chord* / *down to the bass*, the bass in brass. Below it one field for a link, a button for a file, a demo song, and songs read before. A file can be dropped anywhere.
- **Song:** the ribbon with the chord being heard, the timeline (FFT picture, chords, loop), the controls (play, speed, transpose, metronome with count-in, loop, detailed, numbers), and under it the whole chart on ivory paper, four bars a line, two on a phone. Any chord or beat can be clicked.
- **Out:** print or save as PDF, copy as text.
- **Bottom:** the extension for Chrome and for Firefox, the source, licences.

Colours and type are the panel's. The felt fills the page; the chart is the one light thing on it.

## Motion

Chords, playhead and keyboard actions never animate. Buttons answer a press (scale .97, 120 ms). The song's screen rises 8 px and fades in, 240 ms, once per song. The FFT picture is uncovered by a scaled cover, never by layout. Loop handles follow the pointer exactly and settle on the nearest bar with a spring. Reduced motion keeps fades only.

## Kept in the browser

Charts (300 at most) and the last 8 sound files, so they open again at once; each can be removed. Nothing is sent anywhere. YouTube's player is only loaded for a YouTube link.
