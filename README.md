# Nocturne Piano

Nocturne is a portable Windows x64 MIDI player and piano practice studio. It includes an offline sampled grand piano, a falling-note keyboard, and support for a computer keyboard, touch, mouse, or a MIDI input.

## Start playing

Download **Nocturne.exe** from the [latest published release](https://github.com/thegoatasf/nocturne-piano/releases/latest). This working tree contains **1.2.0-rc.2**. Features described below may be newer than the published build.

Open **Library** to choose a MIDI folder, browse its subfolders, or open a single file. You can also drop a MIDI onto the piano or pass a filename to the executable. The app remembers the folder and refreshes it when you open the library or return to it. Use the stars to collect favorites; **Recently played** lists your last 24 library selections.

## Practice

| Mode | What happens |
| --- | --- |
| Listen | The grand piano plays the song. Seek, change speed, or repeat a phrase. |
| Learn | Playback waits at your chosen pitches. Play the highlighted notes to move on; chords can be entered one note at a time. |
| Rhythm | The song keeps moving. Feedback covers note accuracy, early or late attacks, and how long you held the keys. |

In Learn or Rhythm, choose both hands, a hand split, or a MIDI track. Nocturne plays the remaining notes as accompaniment. In **Settings**, enable a count-in, change the beat grid, fit the piano to the current song, show note names, or adjust input-delay correction. Settings → Notes previews eight falling-note styles using your colors and glow. Sound contains the song metronome and volume controls. Input contains MIDI connection and the playing guide.

**Phrase loop** sets start and end points at the playhead. **Practice what I missed** repeats a difficult passage more slowly and raises the speed after three clean repeats. Finishing the drill restores your previous position and loop.

Open **Journal** to save a named position or active loop, return to it, and review your recent takes for that song. Timing error is the mean absolute difference between scored attacks and their targets. Hold feedback follows the written key release even if the MIDI sustain pedal keeps the piano ringing.

**Library → Exercises** offers twelve scales, harmony, rhythm, and technique exercises. Select a key and choose right hand, left hand, or both in octaves. Each variation remembers its own position and journal.

## Computer keyboard

| Control | Action |
| --- | --- |
| A S D F G H J K L | White keys |
| W E T Y U O P | Black keys |
| Shift | Sustain while held |
| [ and ] | Lower or raise the computer keyboard octave |
| Backslash | Match the octave of the next Learn target |
| Space | Play or pause when the transport has keyboard focus or focus is on the piano |
| Ctrl+O / Ctrl+, / ? | Library / settings / playing guide |

Settings, journals, and file locations are stored in the local Electron user-data directory. MIDI contents stay on your computer. On launch, a packaged build checks GitHub for a newer stable Windows release and offers its download page. Playback and practice work offline.

## Development and verification

Use Windows x64 with Node.js 22.12 or later and npm.

- Run `npm ci` to install the locked dependencies.
- Run `npm start` for desktop development.
- Run `npm test` for music, release comparison, and main-process persistence tests.
- Run `npm run test:studio` for muted headless UI tests using a temporary browser profile. The suite detects Edge or Chrome. Set `NOCTURNE_TEST_BROWSER` to use a different Chromium executable.
- Run `npm run build -- --publish never` to produce a local portable build. To keep the active executable available, add `--config.directories.output=dist-candidate`.

To publish a stable update, set the package and lockfile to the stable version, run both test suites, build from the corresponding commit, then publish its tag on GitHub with **Nocturne.exe** attached. Startup checks ignore drafts, prereleases, and releases without the Windows executable.

See [third-party credits](vendor/CREDITS.txt) for the piano samples and MIDI parser.
