# Chroma Audio Player 1.3.0 — modular source

Browser-only player based directly on 1.2.9. Playback, metadata, playlist and
gapless code remain unchanged; 1.3.0 adds visualizer controls and a new level
ribbon rendering mode. No backend required.

## What's new in 1.3.0

- **Collapsible visualizer** — the visualization area can be collapsed; canvas
  rendering stops entirely while playback and track changes keep working.
- **Level-ribbon mode** — a new mirrored level-bar visualization, switchable
  with the classic ring mode from the appearance drawer.
- **Rendering only when visible** — the visualizer and the spectrum panel stop
  their animation loops when the tab is hidden or the element is off-screen,
  and resume automatically when visible again.
- **Persisted visualizer state** — the enabled flag and the selected mode are
  saved in `localStorage` and restored on startup.

## Structure

- `page.template.html` — page structure and SVG icons (source template; the
  release build inlines its CSS/JS references)
- `styles/base.css` — global variables and shared controls
- `styles/player.css` — player and visualization layout
- `styles/appearance.css` — drawers, crop UI, and appearance controls
- `styles/equalizer.css` — equalizer controls
- `styles/playlist.css` — playlist layout and interactions
- `styles/spectrum.css` — spectrum comparison panel
- `styles/responsive.css` — mobile rules and final UI refinements
- `scripts/core.js` — shared state, storage, utilities, and translations
- `scripts/audio-analysis.js` — audio graph, metadata, and track analysis
- `scripts/playlist.js` — files, playlist, selection, and gapless playback
- `scripts/player.js` — transport controls, equalizer, spectrum, and visualizer
- `scripts/interface.js` — cursor, scrollbars, drag/drop, and panels
- `scripts/appearance.js` — background, crop, palette, and startup restoration
- `build.mjs` — combines the source files into one distributable HTML

## Shared variables

Shared state is declared once, mainly in `scripts/core.js`. The classic scripts
load synchronously in the order shown in `page.template.html`, so later files
use the same bindings instead of declaring duplicate variables. Do not add
`async`, `defer`, or `type="module"` to individual script tags without
converting the code to imports/exports first.

## Run and build

Open `page.template.html` in a modern browser. To rebuild the single-file
release (`.bundled.html`), run:

```sh
node build.mjs
```
