# Chroma Audio Player 1.2.9 — modular source

The browser-only 1.2.9 player is split by responsibility. It requires no backend.

## Structure

- `index.html` — page structure and SVG icons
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

Shared state is declared once, mainly in `scripts/core.js`. The classic scripts load synchronously in the order shown in `index.html`, so later files use the same bindings instead of declaring duplicate variables. Do not add `async`, `defer`, or `type="module"` to individual script tags without converting the code to imports/exports first.

## Run and build

Open `index.html` in a modern browser. To rebuild the single-file release, run:

```sh
node build.mjs
```
