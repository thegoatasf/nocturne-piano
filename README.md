# Nocturne Piano

A portable Windows MIDI piano studio with a sampled grand piano and a customizable falling-note view.

## Play and practice

Download **Nocturne.exe** from [the latest release](https://github.com/thegoatasf/nocturne-piano/releases/latest). Open Library and choose a MIDI folder or a single file. Use Listen for playback, Learn to wait for each pitch or chord, and Rhythm for timing feedback. Practice tools include A/B loops, a metronome, hand splits, track selection, and built-in exercises.

The app remembers your folder, settings, and practice position locally. On launch it checks GitHub for a newer stable Windows release and offers to open its download page. Piano playback and practice work offline.

## Develop and release

On Windows with Node.js and npm installed, run `npm ci` and `npm start`. Run `npm run build` to generate `dist/Nocturne.exe`.

To publish an update, increment the package version with `npm version patch`, build from that tagged commit, push the commit and tag, then publish a stable GitHub release for the tag with **Nocturne.exe** attached. The launch check compares the installed version with the latest stable release.

See [third-party credits](vendor/CREDITS.txt) for the piano samples and MIDI parser.
