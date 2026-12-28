# Chroma Audio Player 1.6.0 — Fullscreen Motion

Chroma Audio is a customizable music player with synchronized lyrics, an
equalizer and two visualizer modes. The release combines the template,
styles and scripts into one HTML file.

## Features

- **Fullscreen motion** — the ring and lyrics tilt independently on wide
  screens. The ribbon shares a plane with the lyrics. During playback a
  smooth, randomized camera path takes over after five seconds of inactivity.
  Both parallax and idle motion are configurable in Appearance.
- **Lyrics overlay** — LRC files are matched by file name when dropped together
  with the audio, can be dropped individually, or picked from the appearance
  drawer. Three lines are visible at a time, the current one highlighted, and
  the column scrolls with the track.
- **Placement** — the lyrics sit centered on the right half of the frame while
  the ring visualizer is active, and return to the bottom strip in level-ribbon
  mode or on narrow windows.
- **Ring shift** — the ring moves left when lyrics become visible and eases back
  when they are hidden; the shift is animated and never replays on mode change.
- **Encoding detection** — BOM, then strict UTF-8, then GB18030, so lyric files
  saved by different editors load without manual conversion.
- **Duration check** — the last timestamp is compared against the audio duration
  and a mismatch is reported in the drawer, without blocking playback.
- **Folder import** — each track has a stable ID. A single matching LRC file
  from the same directory is stored with the track in IndexedDB. The bounded
  lyrics cache in `localStorage` uses record IDs and migrates old fingerprints.
- **Playlist storage** — edits update an ordered manifest. Audio and LRC
  files are stored separately, so reordering never rewrites them.
- **Analysis cache** — the player stores tags and the measured frequency
  range under `analysis:<track ID>` in IndexedDB. Two analysis jobs can run
  concurrently. Increase `ANALYSIS_VERSION` in `scripts/library.js` after
  changing tag parsing or frequency measurement.
- **Appearance** — photo colors are offered as swatches. Hover or focus
  the visualizer options to preview their motion.
- **Tab title** — the document title and `mediaSession` metadata follow playback,
  so system media controls show the current track.

## Structure

- `page.template.html` — page structure and SVG icons (source template; the
  release build inlines its CSS/JS references)
- `styles/base.css` — global variables and shared controls
- `styles/player.css` — player and visualization layout
- `styles/appearance.css` — drawers, crop UI, and appearance controls
- `styles/equalizer.css` — equalizer controls
- `styles/playlist.css` — playlist layout and interactions
- `styles/spectrum.css` — spectrum comparison panel
- `styles/lyrics.css` — lyrics layer, drawer scrollbar, and their responsive rules
- `styles/responsive.css` — mobile rules and final UI refinements
- `scripts/core.js` — shared state, preferences, utilities and translations
- `scripts/library.js` — IndexedDB, migration, playlist saves and analysis cache
- `scripts/audio-analysis.js` — audio graph, metadata, and track analysis
- `scripts/playlist.js` — files, playlist, selection, and gapless playback
- `scripts/player.js` — transport controls, equalizer, spectrum, and visualizer
- `scripts/interface.js` — cursor, scrollbars, drag/drop, and panels
- `scripts/appearance.js` — background, crop, palette, and startup restoration
- `scripts/lyrics.js` — LRC parsing, binding, rendering, and verification
- `scripts/ring-shift.js` — ring offset while lyrics are visible
- `scripts/fullscreen-motion.js` — fullscreen perspective, pointer control and idle camera motion
- `scripts/drawer-scroll.js` — custom scrollbar for the appearance drawer
- `scripts/tab-title.js` — document title and media session metadata
- `build.mjs` — combines the source files into one distributable HTML

## Shared variables

Shared state is declared once, mainly in `scripts/core.js`. The classic scripts
load synchronously in the order shown in `page.template.html`, so later files
use the same bindings instead of declaring duplicate variables. Do not add
`async`, `defer`, or `type="module"` to individual script tags without
converting the code to imports/exports first.

## Run and build

Open `page.template.html` in a modern browser. To rebuild the single-file
release, run:

```sh
node build.mjs
```

The output is written to `chroma-audio-player-release-1.6.0.bundled.html`. The
version string in the footer comes from `const version` at the top of
`build.mjs`. Copy the bundle to `../index.html` to update the main entry.

## Browser tests

Run the following from this source directory with Node.js, Playwright and
Edge installed. The tests use an isolated browser and temporary audio files.
Set `BROWSER_CHANNEL=chrome` to use Chrome. The player and the build have
no Playwright dependency.

```sh
node ../tests/playlist.cjs
node ../tests/playlist.cjs page.template.html
```
