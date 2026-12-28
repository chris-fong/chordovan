# Chord panel

A Chrome extension that shows the chords of the music playing in a tab, slash chords included. Everything runs on your computer.

## Build

    npm install
    python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
    ./tools/fetch_models.sh        # downloads the chord model (9.4 MB) and splits it in five
    npm run build

Then open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `dist` folder.

## Use

Play music, then click the toolbar button. After 4 seconds the sound returns, 4 seconds late, and the chords land with it. Click again to stop.

## Tests

    npm test                                  # analysis and logic
    node tests/browser/capture.mjs            # real Chrome, separate temporary profile, silent
    node tests/browser/transpose.mjs
    node tests/browser/panel.mjs

`docs/superpowers/` holds the design and plan, `docs/results/` the measurements.
