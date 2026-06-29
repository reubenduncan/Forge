# CLAUDE.md — KotOR.js

Working notes for the KotOR.js engine + **Forge** modding suite. Keep this file current:
record non-obvious findings, time-savers, and a change log as work progresses.

## What this repo is
- TypeScript reimplementation of BioWare's Odyssey engine (KotOR I + TSL / KotOR II).
- Renderer: three.js. Desktop packaging: Electron. Also runs in Chrome (browser).
- Ships several apps as separate webpack bundles (see Bundles).
- **Forge** is the in-repo modding suite. An active refactor is making it first-class
  (Unity/Unreal-style shadcn UI). See `/Users/reuben/.claude/plans/binary-petting-eclipse.md`
  for the full plan.

## Build / run commands
- `npm install` — install deps (node_modules is NOT committed; install before anything).
- `npm run webpack:dev` — one-off dev build of all bundles → `dist/`.
- `npm run dev` — webpack-dev-server (browser dev, HMR). Use this + Chrome to test Forge.
- `npm run webpack:prod` — production build.
- `npm start` — compile Electron main (`tsconfig.electron.json`) + launch Electron.
- `npm test` — Jest (ts-jest, node env). Test files: `**/*.test.ts` (colocated next to source).

## Bundles (webpack.config.js → webpack/*.js)
| Bundle    | Config              | Entry                          | Output        |
|-----------|---------------------|--------------------------------|---------------|
| KotOR lib | webpack/KotOR.js    | src/KotOR.ts                   | dist/ (global `KotOR`) |
| Launcher  | webpack/Launcher.js | src/apps/launcher/index.tsx    | dist/launcher |
| Game      | webpack/Game.js     | src/apps/game/index.tsx        | dist/game     |
| Forge     | webpack/Forge.js    | src/apps/forge/index.tsx       | dist/forge    |
| Debugger  | webpack/Debugger.js | src/apps/debugger/index.tsx    | dist/debugger |

- All bundles compile via **esbuild-loader**. Forge uses `tsconfig.forge.json`.
- Forge externals map `@/KotOR` / `@/apps/forge/KotOR` → the global `KotOR` bundle, plus
  `three` → `THREE` and `fs` → `window.fs`. The engine is loaded as a separate global script.

## Engine essentials
- `src/GameState.ts` — central engine singleton (static). Key methods:
  - `GameState.setDOMElement(el)` then `GameState.Init()` → creates renderer/canvas, appends
    to `el`. `GameState.LoadModule(name, waypoint?, …)` (≈ line 962) loads a module by resref.
    This is the play-test entry point used by Forge.
- `KotOR.ApplicationProfile` — holds game dir (`.directory` for Electron, `.directoryHandle`
  for browser) and `.GameKey` (KOTOR vs TSL). `KotOR.ConfigClient` persists config.
- Game key differs per game (KOTOR vs TSL) — many systems branch on it.

## Forge architecture (current, pre-refactor)
- Entry `src/apps/forge/index.tsx` → `App.tsx` → `ForgeState` (static singleton manager).
- Init: `ForgeState.VerifyGameDirectory` → `InitializeApp` → `ForgeInitializer.Init` →
  `TabResourceExplorerState.GenerateResourceList`.
- UI (being replaced): bootstrap/react-bootstrap + SCSS, custom `EditorTabManager` +
  `LayoutContainer` split panes, ~30 editor tabs under `states/tabs/Tab*State.tsx` +
  `components/tabs/tab-*`. A `Project`-based workflow (being scrapped).
- 3D/module editor (REUSE): `UI3DRenderer.tsx`, `module-editor/Forge*.ts`
  (Area/Module/Room/Creature/Door/Placeable/Trigger/Waypoint/Sound/Store/Encounter/Camera),
  `TabModuleEditorState.tsx` (selection raycast, transform tools, ghost placement, vertex helpers).
- Filesystem: dual browser/Electron paths. See `ForgeFileSystem.ts`, `GameFileSystem`,
  `helpers/PathParse.ts`, `FileTypeManager.ts`, and the drag/drop handlers in `App.tsx`.

## Refactor target (Forge-first)
Three-pane shadcn shell: **left** = game-directory file tree + module-component tree (grouped
by template type + top-level module entry); **center** = 3D scene with a **Play** button that
mounts `GameState` in-process to play-test the loaded module; **right** = Inspector for the
selected object (models, textures, UT* templates, module GFF `.ifo`/`.are`/`.git`). A module is
opened by selecting a `.mod`/`.rim` from the file tree (no more Project workflow). Tailwind +
shadcn are scoped to the Forge bundle only; other bundles keep bootstrap.

## Environment gotchas
- This repo lives on a non-HFS volume → macOS sprays **AppleDouble `._*` files** everywhere,
  including inside `.git/`, which causes `non-monotonic index` git errors. Clean with
  `find . -name '._*' -type f -delete`. `._*` and `.DS_Store` are now in `.gitignore`.
- `node_modules` is not present on a fresh checkout — run `npm install` first.

## Change log
- **Phase 0 (chore/repo-hygiene):** removed 1761 AppleDouble `._*` files (fixed git errors);
  added `._*` + `.DS_Store` to `.gitignore`; created this CLAUDE.md; stood up Jest harness.
- **Phase 1 (feat/forge-tailwind-shadcn):** added Tailwind v3 + shadcn foundation, scoped to
  the Forge bundle. `tailwind.config.js` content globs limited to `src/apps/forge/**`;
  `postcss.config.js` (tailwind+autoprefixer) only runs via a Forge-local `forgeCssRule` in
  `webpack/Forge.js` (other bundles use the plain shared `cssRule`, so Tailwind cannot leak).
  Theme tokens in `src/apps/forge/styles/tailwind.css` (dark editor theme on `:root`).
  shadcn components live in `src/apps/forge/ui/` (`cn` in `ui/lib/utils.ts`); created button,
  resizable, separator, scroll-area, tooltip, dialog, input, label, dropdown-menu, menubar.
  Verified: Tailwind utilities/vars present in `dist/forge/forge.js`, absent from `dist/game/`.

- **Phase 2 (feat/forge-shell):** replaced the legacy tab/LayoutContainer UI with a
  shadcn three-pane shell. New `App.tsx` keeps the engine init/grant/loading lifecycle and
  renders `components/shell/ForgeShell.tsx` (menubar + resizable file/module docks + scene +
  inspector + status bar). Added Zustand store `store/forgeStore.ts` (gameDir, gameKey,
  openModule, selection, playMode, settingsOpen). Pinned `react-resizable-panels@^2.1.7`
  (v4 renamed exports and breaks the shadcn resizable component). **Slimmed `app.scss`** to
  only the surviving legacy chrome (font-awesome, grant-access modal, keyframes, fonts) —
  removed bootstrap + global `button{}`/forms/layout styles that bled onto shadcn buttons.
  Verified in Chrome (menubar, dropdown, Settings dialog, theme) with no console errors.

### Dev / UI testing
- **`?ui=preview`** on the forge URL renders the shell WITHOUT engine init or a game
  directory — use it to build/screenshot UI when game files aren't available. Real runs use
  `http://localhost:8080/forge/?key=kotor` (will show the grant-access gate until a game dir
  is granted). Dev server: `npm run dev` → port 8080, serves `dist/`, `writeToDisk: true`.
- After changing an installed dependency version, **restart** the dev server (HMR won't pick
  up node_modules changes; you'll see stale ENOENT module errors otherwise).

### shadcn usage notes
- Import path: `@/apps/forge/ui/<component>`; `cn` from `@/apps/forge/ui/lib/utils`.
- To add a new shadcn component, hand-create the file under `src/apps/forge/ui/` (do NOT run
  the shadcn CLI — this project has no components.json / standard alias setup). Install the
  matching `@radix-ui/react-*` dep first.
- Tailwind only processes `.css` in the Forge bundle. Utilities used in `.tsx` are picked up
  via the content globs; no need to touch other bundles.
