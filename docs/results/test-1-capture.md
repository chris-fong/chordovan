# Test 1: Spotify capture and delay

Status: **not run yet**

## Steps

1. Open `chrome://version` and note the version below.
2. Open `chrome://extensions`, turn on Developer mode, click "Load unpacked", choose `/Users/chris/Documents/My_CodeBase/chord-extension/experiments/spotify-capture/`.
3. Pin "Capture test" to the toolbar (puzzle-piece icon, then pin).
4. Open `https://open.spotify.com`, sign in, start a song. Use material without long silences. Keep it playing until step 8 tells you to pause.
5. Click the "Capture test" button once. The badge shows `...`, then the level in dBFS each second (for example `-23`; `-99` is silence).
6. Listen: sound should drop out for about 2 s, then continue 2 s late, with no second copy underneath. Do not pause yet.
7. After 60 s the badge changes to `OK` or `LOW` and stays. Hover over the button and copy the tooltip (for example `OK: 58/60 s above -60 dBFS, now -23 dBFS`).
8. Only after the badge shows `OK` or `LOW`, check the delay: press pause in the player. Sound should continue for about 2 s. Then press play and let the song resume.
9. With the song playing, click the button again. Normal, undelayed playback should return at once. The badge clears; the tooltip keeps the result.
10. Control: open `https://www.youtube.com`, play a music video, repeat steps 5-9.

If the badge shows `ERR`, hover over the button and copy the reason.

## Pass criteria (both sites)

- Level above -60 dBFS in at least 57 of 60 seconds.
- Sound is heard 2 s late, with no undelayed copy underneath.
- A second click restores normal playback at once.

## Results

Date: not run yet
Chrome version: not run yet

| | Spotify | YouTube (control) |
|---|---|---|
| Song / video | not run yet | not run yet |
| Badge after 60 s (OK / LOW / ERR) | not run yet | not run yet |
| Tooltip text | not run yet | not run yet |
| Typical level on badge (dBFS) | not run yet | not run yet |
| Heard 2 s late (yes / no) | not run yet | not run yet |
| Undelayed copy underneath (yes / no) | not run yet | not run yet |
| Second click restored playback at once (yes / no) | not run yet | not run yet |
| Pass / fail | not run yet | not run yet |

Notes: not run yet

**If Spotify fails: stop and return to Chris.**
