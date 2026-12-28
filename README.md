# Chord panel

A Chrome extension that shows the chords of the music playing in a tab, slash chords included. Everything runs on your computer.

## Build

    npm install
    python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
    ./tools/fetch_models.sh        # downloads the chord model (9.4 MB) and splits it in five
    npm run build

Then open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `dist` folder.

## Use

Play a song, then click the toolbar button. The player rests for about ten seconds while the whole song is read, then carries on with its chords. Where a site keeps its sound to itself (Spotify), chords are followed live and the sound plays 4 seconds late. Click again to stop.

YouTube pages that were open before the extension was installed or updated need one refresh.

## Tests

    npm test                                  # analysis and logic
    node tests/browser/capture.mjs            # real Chrome, separate temporary profile, silent
    node tests/browser/whole.mjs <song>       # reading a song before it plays
    node tests/browser/transpose.mjs
    node tests/browser/panel.mjs

`docs/superpowers/` holds the design and plan, `docs/results/` the measurements.
