# Chroma Audio Player 2.0.0 — Chroma Spatial and playback controls

Chroma Audio is a customizable music player with synchronized lyrics, an
equalizer and two visualizer modes. The release combines the template,
styles and scripts into one HTML file.

## Features

- **Chroma Spatial** uses one processing engine with two EQ profiles. Manual EQ and headroom are preserved while bypassed.
- **Playback** supports sequential play, list repeat, shuffle with history and an independent repeat-one switch.
- **Fullscreen controls** adapt to the photo behind each control. The C1 ribbon follows playback progress.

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
- `scripts/playlist.js` — file import, playlist editing and selection
- `scripts/shuffle.js` — playback order, random selection and history
- `scripts/chroma-spatial.js` and `scripts/spatial-panel.js` — effect engine and preset controls
- `scripts/fullscreen-controls.js` and `scripts/dock-contrast.js` — fullscreen transport and background contrast
- `scripts/player.js` — transport controls and media events
- `scripts/playback-state.js` and `scripts/gapless.js` — playback state, preload and track handoff
- `scripts/equalizer.js` and `scripts/spectrum.js` — manual EQ and spectrum comparison
- `scripts/visualizer*.js` — canvas renderers and frame scheduling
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

The build updates `chroma-audio-player-release-2.0.0.bundled.html` and
`../index.html`. Run `node build.mjs --check` to verify both without writing.
The application version is in the template metadata.

## Audio regression checks

Edit the processor under `spatial/` and run `node build.mjs` to regenerate
`scripts/chroma-spatial.js` and both HTML files. The two spatial presets
reserve 2 dB before linked stereo limiting. The detector checks intersample
peaks at 4× and the release ramp lasts 32 ms. Manual EQ is unchanged.

Run these checks from this source directory. The first compares the optimized
processor with the reference fixture during preset changes, retuning and
resets. The second requires Python, NumPy and SciPy and checks synthetic
signals with independent 8× interpolation.

```sh
node ../tests/audio-audit/switch-check.cjs
python ../tests/audio-audit/stress.py
```

## Browser tests

From this directory, use Node.js with Playwright and Edge installed.
The tests run in isolated browser profiles. The upgrade test loads the archived
1.6.0 release and the current build at the same intercepted URL.

```sh
node ../tests/run.cjs
node ../tests/run.cjs upgrade pro playlist
node ../tests/playlist.cjs page.template.html
```
