<p align="center"><img src="assets/logo.png" alt="MP_WhiteBoard" width="460"></p>

<p align="center">
  <a href="https://github.com/melur-cu/MP_WhiteBoard/actions/workflows/ci.yml"><img src="https://github.com/melur-cu/MP_WhiteBoard/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/melur-cu/MP_WhiteBoard/releases/latest"><img src="https://img.shields.io/github/v/release/melur-cu/MP_WhiteBoard?label=download" alt="Latest release"></a>
</p>

An OpenBoard-style whiteboard for teaching classes, plus a mode for drawing on top of any website.

## Install (about 1 minute)
1. Download `MP_WhiteBoard-vX.Y.Z.zip` from the [latest release](https://github.com/melur-cu/MP_WhiteBoard/releases/latest) and unzip it into a folder you'll keep (e.g. `Documents/MP_WhiteBoard`).
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right switch).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Pin the extension (puzzle icon → pin MP_WhiteBoard) so the icon is always in the toolbar.

Works in Chrome, Edge, Brave and other Chromium browsers.

## Two ways to use it
**Whiteboard** – click the icon → *Open whiteboard* (or `Alt+Shift+W`).
- Pen, highlighter, eraser, line, arrow, rectangle, ellipse, text, laser pointer, select/move
- 8 colours + custom colour, size slider, filled shapes
- Backgrounds: white, grid, ruled, dots, chalkboard, chalk grid, black
- Multiple pages with thumbnails (drag to reorder, duplicate, delete)
- Endless canvas: pan (Space-drag or hand tool), zoom (Ctrl+wheel, pinch on touch screens)
- Insert images: button, paste (Ctrl+V) or drag-and-drop
- Undo/redo, export current page as PNG, export **all pages as a PDF** for students
- Auto-saves in the browser; save/open `.json` board files to keep or share lessons

**Draw on any web page** – click the icon → *Draw on this page* (or `Alt+Shift+D`, or right-click → *Draw on this page*).
- Pen, highlighter, arrow, rectangle, eraser, laser pointer
- Drawings stick to the page as you scroll
- **Board** button covers the page with a whiteboard, then a chalkboard, then back to the page
- Mouse button (or `Esc`) lets you click and scroll the page normally again
- Pressing the shortcut again hides/shows the toolbar and drawings; ✕ closes and discards them

## Shortcuts (whiteboard)
`V` select · `G`/Space pan · `P` pen · `H` highlighter · `E` eraser · `L` line · `A` arrow · `R` rectangle · `O` ellipse · `T` text · `K` laser · `1–8` colours · `[` `]` size · `Ctrl+Z`/`Ctrl+Y` undo/redo · `Delete` delete selection · `←` `→` pages · `N` new page · `0` reset zoom · `F` full screen · `?` help

You can change the two global shortcuts at `chrome://extensions/shortcuts`.

## Notes
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store and the built-in PDF viewer, so "Draw on this page" won't work there. Use the whiteboard instead (you can paste a screenshot onto it).
- Boards are stored locally in this browser profile. Use *Save board file* to back up or move lessons between computers.

## Development
The extension source is in [`extension/`](extension). It has no build step: load that folder with **Load unpacked** while developing.

```bash
npm install
npx playwright install chromium
npm run ci        # validate manifest → lint → browser smoke tests → build zip
```

| Command | What it does |
|---|---|
| `npm run validate` | Checks `manifest.json` and that every referenced file exists |
| `npm run lint` | ESLint on the extension, scripts and tests |
| `npm test` | Loads the extension in Chromium and tests drawing, shapes, text, eraser/undo, pages, PDF export, saving and the page overlay |
| `npm run build` | Creates `dist/MP_WhiteBoard-v<version>.zip` |

## CI/CD
- **CI** ([`ci.yml`](.github/workflows/ci.yml)) runs on every push to `main` and every pull request: validate → lint → smoke tests → build. The zip and a screenshot are attached to each run as artifacts.
- **Release** ([`release.yml`](.github/workflows/release.yml)) runs when you push a version tag. It reruns all checks, makes sure the tag matches the manifest version, and publishes a GitHub Release with the zip attached.

To release a new version:
```bash
# 1. bump "version" in extension/manifest.json (e.g. 1.0.1) and commit
git tag v1.0.1
git push origin main --tags
```

**Optional: Chrome Web Store.** Once the extension is listed on the Web Store, add these repository secrets (Settings → Secrets and variables → Actions) and each release will also be uploaded and published there: `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`. Without them that step is skipped.

## Logo
The logo and icons in [`assets/`](assets) and `extension/icons/` are original artwork made for this project and are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). You can use, change and share them freely, with no attribution needed.
