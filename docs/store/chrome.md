# Chrome Web Store listing

Upload `chordovan-chrome.zip` from the latest release at https://chrome.google.com/webstore/devconsole (a developer account costs 5 USD, once).

**Name:** Chordovan: live chords
**Category:** Entertainment
**Website:** https://chris-fong.github.io/chordovan/
**Homepage and source:** https://github.com/chris-fong/chordovan
**Support:** https://github.com/chris-fong/chordovan/issues
**Privacy policy:** https://github.com/chris-fong/chordovan#privacy
**Icon:** `src/web/icons/icon-128.png`

**Short description** (from the manifest): Shows the chords of the music playing in this tab, slash chords included. Everything runs on your computer.

**Description**

Every chord, down to the bass.

Play a song and press the button. A small panel shows the chords as you hear them: E/G♯, not just E. It also shows the key, the tempo and the time signature.

- YouTube songs are read whole before they play. On Spotify and other sites the chords follow live, with the sound 4 seconds late.
- Transpose up to 12 semitones either way. The music moves too.
- See one chord at a time, or the bars as a chart. Click a chord to play from there.
- A metronome on the song's own beat, with a count-in.
- Simple chords or detailed ones, letters or numbers.

Everything runs on your own computer. No sound leaves it, and there is no account.

For the whole chart of a song, to print, loop or slow down, use the site: https://chris-fong.github.io/chordovan/

Open source: https://github.com/chris-fong/chordovan

**Single purpose:** Shows the chords of the music playing in the current tab.

**Permissions**

| Permission | Why |
|---|---|
| tabCapture | Hears the tab's sound where a song cannot be read beforehand, and plays it in another key when the user transposes |
| offscreen | Runs the analysis and plays the sound; a service worker can do neither |
| activeTab, scripting | Puts the panel on the page when the user presses the button, on that tab only |
| storage | Remembers the settings and where the panel stands |
| youtube.com, music.youtube.com | Reads the song's sound from YouTube's own player, so that it is known before it plays |

**Data use:** none is collected or sent. **Remote code:** none.
