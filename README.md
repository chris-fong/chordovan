<img src="src/web/icons/icon-128.png" width="72" alt="">

# Chordovan

**Every chord, down to the bass.** Chordovan reads the chords of a song, slash chords included, with its key, tempo and time signature. It is free, open source, and runs entirely on your own computer.

It comes in two sizes:

| | What it is | Get it |
|---|---|---|
| **The site** | The complete version. Drop in a song and get its whole chart: play it, slow it down, transpose it, loop it, print it. | [chris-fong.github.io/chordovan](https://chris-fong.github.io/chordovan/) |
| **The extension** | The compact version. A panel with the chords, on top of YouTube, Spotify or whatever plays in the tab. | [Latest release](https://github.com/chris-fong/chordovan/releases/latest) for Chrome, Edge, Brave and Opera |

The name is *chord* plus *cordovan*, the deep burgundy leather.

## What works where

| Song | The site alone | The extension |
|---|---|---|
| A file: MP3, WAV, AIFF, FLAC, M4A, OGG, Opus | Read whole | |
| YouTube | Share the tab's sound: chords in time, sound 4 s late, the chart at the end | Read whole before it plays, on YouTube or on the site |
| Spotify and other sites | Share the tab's sound | Live, with the sound 4 s late |

A website cannot read the sound of YouTube or Spotify by itself, so there is no way around the extension or a shared tab. Sharing a tab's sound needs Chrome or Edge on a computer. Some videos may only be played on YouTube itself; use the extension there.

## Installing the extension

1. Download `chordovan-chrome.zip` from the [latest release](https://github.com/chris-fong/chordovan/releases/latest) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder.
3. Play a song and click the Chordovan button in the toolbar. YouTube pages that were already open need one refresh.

### Firefox

Not ready yet. Firefox does not let extensions capture a tab's sound, so that version will read YouTube songs only. The site already works in Firefox with song files.

## How it reads a song

1. An FFT runs over the whole song: beats, tuning, and how loud each bass note is.
2. A finer pitch analysis feeds five small neural networks, whose answers are averaged.
3. The likeliest path through the chords is found, on the beat. Verses and choruses that return correct one another.
4. You see that first chart after about ten seconds. Then the song is heard once more at half speed, which corrects the short chords.

It is not always right. On four live worship recordings, about one beat in seven has a different root or bass than the written sheet, and musicians don't always play as written.

## Privacy

No sound, link, chart or anything else leaves your computer. There is no account, no tracking and no server. Charts and the last eight song files are kept in your browser, and you can remove them. The site loads YouTube's own player when you open a YouTube link; that is the only thing it asks of anyone else.

## Building it

Needs Node 24.

    npm install
    npm run build          # the extension, into dist/
    npm run build:web      # the site, into site/
    npm test
    npm run types

Checks in a real Chrome, with a separate temporary profile and no sound:

    node tests/browser/panel.mjs
    node tests/browser/capture.mjs
    node tests/browser/transpose.mjs
    node tests/browser/whole.mjs <song>
    node tests/browser/web.mjs <song>
    node tests/browser/webTabs.mjs

`src/analysis` holds the music, `src/songs` the reading of whole songs, `src/extension` and `src/web` the two versions. `docs/superpowers/` has the designs, `docs/results/` the measurements.

## Licence

MIT, see [LICENSE](LICENSE). The chord networks are by Junyan Jiang, Ke Chen, Wei Li and Gus Xia ([Music X Lab](https://github.com/music-x-lab/ISMIR2019-Large-Vocabulary-Chord-Recognition), MIT). Everything used is listed in [THIRD-PARTY.txt](THIRD-PARTY.txt).
