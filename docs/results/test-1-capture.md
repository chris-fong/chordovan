# Test 1: Spotify capture and delay

Status: **passed on Spotify and YouTube**, run by Chris on 2026-12-28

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

Date: 2026-12-28
Chrome version: 159.0.8154.113 (read from the installed app, not from chrome://version)

| | Spotify | YouTube (control) |
|---|---|---|
| Song / video | not given | not given |
| Badge after 60 s (OK / LOW / ERR) | not given | not given |
| Tooltip text | not given | not given |
| Typical level on badge (dBFS) | not given | not given |
| Heard 2 s late (yes / no) | not given | not given |
| Undelayed copy underneath (yes / no) | not given | not given |
| Second click restored playback at once (yes / no) | not given | not given |
| Pass / fail | pass | pass |

Notes: Chris reported "Both passed" against the criteria above. The individual readings were not given, so they are not recorded here.

**If Spotify fails: stop and return to Chris.**
