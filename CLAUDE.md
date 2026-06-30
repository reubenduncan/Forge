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

## New Forge architecture (implemented)
Entry `index.tsx` → `App.tsx` (keeps engine init/grant/loading) → `components/shell/ForgeShell`
(shadcn three-pane). Cross-pane UI state in `store/forgeStore.ts` (zustand): `gameDir`,
`gameKey`, `openModule`, `moduleData`, `selection`, `playMode`, `settingsOpen`.
- **Left top** `components/FileTree` — lazy game-dir tree via `fs/` provider (`fileTree.ts`
  pure core + `GameFileSystemProvider`/`MockFileSystemProvider`, selected by `fs/provider.ts`).
  `.mod`/`.rim` → `setOpenModule`; other files → `setSelection` (`fs/resourceKinds.ts`).
- **Left bottom** `components/ModuleTree` — groups by template type (`module/moduleTypes.ts` +
  `moduleParse.ts`); loaded by `module/loader.ts` (Real via ERF/RIM/GFF, Mock for preview).
  Live GFFs held in `module/ModuleSession` (non-reactive — UI reads `store.moduleData`).
- **Center** `components/SceneView` — `scene/sceneController` (reuses `TabModuleEditorState`'s
  `UI3DRenderer`) + shadcn tool palette; `scene/sceneModule` builds the scene from session GFFs;
  `scene/playController` runs the engine in-process on Play.
- **Right** `components/Inspector` — routes by `selection.kind`; `GFFFieldsView` renders
  `.ifo`/`.are`/GIT-instance fields.
- shadcn primitives in `ui/`; Tailwind scoped to the Forge bundle (Phase 1).

## Remaining cleanup (follow-ups, not yet done)
- Legacy tab UI (`MenuTop`, `LayoutContainer`, `components/tabs/*`, `states/tabs/Tab*` except
  the reused `TabModuleEditorState`) and the Project workflow (`Project.ts`,
  `ProjectFileSystem.ts`, `RecentProject.ts`, `TabProjectExplorerState`, `enum/ProjectType.ts`,
  `ModalNewProjectState`) are now unused by the shell but still in the bundle — safe to delete
  once `SceneView` no longer depends on `TabModuleEditorState` (lift renderer/tool logic out).
- `react-bootstrap` / bootstrap can be dropped from Forge only after the legacy tabs are removed.
- Things only testable with real game files: real `.mod`/`.rim` parse, in-scene geometry,
  the engine play-test launch. Use a real KotOR/TSL install (Settings → game dir) to validate.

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

- **Phase 3 (feat/forge-file-tree-settings):** lazy game-directory file tree + real Settings.
  Filesystem abstraction in `src/apps/forge/fs/`: pure `fileTree.ts` (`deriveChildren`,
  `basename`, `extOf` — unit-tested), `GameFileSystemProvider` (wraps `GameFileSystem.readdir`),
  `MockFileSystemProvider` (preview), `provider.ts` selector (mock when `?ui=preview`).
  `resourceKinds.ts` maps extensions → inspector selection kind (`.mod/.rim` = module).
  `components/FileTree/FileTree.tsx` renders the lazy tree; selecting a `.mod/.rim` sets
  `openModule`, other files set `selection`. Settings dialog (`SettingsDialog.tsx`) uses
  `settings/gameSettings.ts` to pick a directory (`ForgeFileSystem.showOpenDirectoryDialog`),
  validate `chitin.key`, persist to `ApplicationProfile`/`ConfigClient`, and reload; version
  select switches profile via `?key=`. Verified in Chrome preview (tree lazy-loads, open
  module wires status bar/module panel/inspector/Play). Note: `GameFileSystem.readdir` returns
  game-root-relative paths and the **browser** backend prefixes the root folder name at the top
  level — `deriveChildren` normalizes via basename + manual child-path joins.

- **Phase 4 (feat/forge-module-tree):** module component tree. `src/apps/forge/module/`:
  pure `moduleTypes.ts` (`ComponentType`, `COMPONENT_GROUPS`, `groupComponents`) +
  `moduleParse.ts` (`buildComponents` from raw GIT/ARE lists) — both unit-tested.
  `RealModuleLoader.ts` reads the `.mod`/`.rim` via `ERFObject`/`RIMObject` (from a
  `GameFileSystem.readFile` buffer), pulls IFO/ARE/GIT `GFFObject`s, and reads GIT lists
  (labels: `Creature List`, `Door List`, `Placeable List`, `TriggerList`, `Encounter List`,
  `WaypointList`, `SoundList`, `StoreList`, `CameraList`) + ARE `Rooms`. `ModuleSession`
  holds the live GFF objects for the inspector/scene (kept out of the Zustand store).
  `MockModuleLoader` + `loader.ts` selector drive preview. `components/ModuleTree/ModuleTree.tsx`
  renders the top-level module entry + grouped components; selecting sets `selection`.
  Verified in Chrome preview: open module → groups populate with counts → select instance
  updates inspector/status bar. The real `.mod` parse path is untested without game files.

- **Phase 5 (feat/forge-inspector):** the Inspector. `components/Inspector/GFFFieldsView.tsx`
  is a recursive read-only property grid for any GFFStruct (scalars, vectors, nested
  struct/list, CExoLocString) — used for module `.ifo`/`.are` and GIT instance structs.
  `components/Inspector/Inspector.tsx` routes by `selection.kind`: module → IFO/ARE field
  sections (or a summary in preview); instance (creature/door/…) → its GIT struct via
  `ModuleSession.getComponentStruct(type,index)` (or plain info in preview); file resource →
  an info card. Added `moduleData` to the Zustand store (set by ModuleTree after load) so the
  inspector re-renders when a module finishes loading — `ModuleSession` itself is NOT reactive,
  so anything that must update on module load reads `store.moduleData`, not `ModuleSession`.
  Verified in Chrome preview (module summary, instance fallback) with no console errors.

- **Phase 6 (feat/forge-scene-editor):** 3D scene/module editor in the center pane.
  `scene/sceneController.ts` reuses a single `TabModuleEditorState` (owns `UI3DRenderer` +
  grid + transform/selection tooling). `components/SceneView/SceneView.tsx` mounts the renderer
  via the existing `UI3DRendererView`, adds a shadcn tool palette (Select/Move/Rotate/Scale +
  Fit-camera) wired to `controller.setControlMode`, and the Play button. `ScenePanel` now
  renders `SceneView`. `scene/sceneModule.ts` builds the in-editor scene from the live
  IFO/ARE/GIT in `ModuleSession` (mirrors the legacy `FromProject` flow:
  `new ForgeModule(ifo)` → `area = new ForgeArea(git, are)` → `module.setContext(renderer)` →
  `module.load()`); runs only with real game files. Scene clicks bridge to `store.selection`
  (`onSelectionChanged`); inspector has a scene-object case.
  **Gotcha:** do NOT call `TabState.show()/hide()` outside a tab manager (it derefs
  `#tabManager.hideAll`) — drive `controller.ui3DRenderer.enabled` + `.render()` directly.
  Verified in Chrome preview: viewport renders grid + orbit + axis gizmo, tools toggle.

- **Phase 7 (feat/forge-playtest):** in-process play-test. `scene/playController.ts` mounts
  the real `GameState` engine into the center-pane play viewport and loads the open module,
  mirroring the game app's `AppState.beginGame` (GameInitializer.Init once → GUIListBox/
  OdysseyWalkMesh init → `GameState.setDOMElement` → `GameState.Init` → `Start` →
  `LoadModule(name)`). Stop sets `EngineState.PAUSED` and detaches the engine canvas. SceneView
  swaps the editor viewport ↔ play viewport on `playMode`, pausing the editor renderer during
  play. **Webpack:** added `'@/apps/game/KotOR': 'KotOR'` to Forge externals so importing
  `GameInitializer` (which imports `@/apps/game/KotOR`) reuses the global engine instead of
  inlining a second copy. The engine launch needs real game files (skipped in `?ui=preview`,
  which shows a notice); play/stop toggle + viewport swap + PLAYING badge verified in preview.

- **Phase 8 (chore/forge-cleanup-tests):** added unit tests for the store and `ModuleSession`
  (24 tests, 6 suites). Full regression build of all bundles is green. Final architecture map +
  follow-ups documented above. Legacy code deletion deferred (see "Remaining cleanup") because
  `SceneView` still reuses `TabModuleEditorState`. Merged `feat/forge-first` → `master`.

- **fix (fix/forge-git-placeable-sound-position):** real-module scene load crashed in
  `ForgePlaceable.setGITInstance` (`getFieldByLabel('XPosition')` → null). The `Forge*` GIT
  conventions diverge from the game's: **placeables/doors use `X`/`Y`/`Z` + `Bearing`**, while
  creatures/triggers/waypoints/encounters/items/stores/**sounds** use
  `XPosition`/`YPosition`/`ZPosition` + `XOrientation`. `ForgePlaceable` wrongly read `XPosition`
  and `ForgeSound` wrongly read `X`. Both now read defensively (try both conventions, guard
  nulls). If other `Forge*.setGITInstance` hit null fields on real modules, harden them the
  same way (mirror the engine's `hasField` guards).

- **fix (fix/forge-area-lyt-vis):** real-module load crashed in `ForgeArea.loadRooms`
  (`this.visObject` undefined → `.getRoom`). `ForgeArea` sourced LYT/VIS from the scrapped
  `ProjectFileSystem`, which returns nothing in the Forge-first flow. Fix: `scene/sceneModule`
  injects `LYTObject`/`VISObject` read from the module's own archive (`ModuleSession.payload.
  archive`, resTypes `lyt`=3000/`vis`=3001) onto the area before load; `ForgeArea.load` now only
  falls back to ProjectFileSystem when not pre-injected, runs the LYT room-sort whenever a
  layout is present, and always defaults `visObject` to an empty `VISObject` (matches the
  engine). **Reminder:** legacy `ForgeArea`/`Forge*` still reference `ProjectFileSystem`;
  module-archive sourcing is the pattern to extend when more project-FS reads surface.

- **feat (feat/forge-bif-archive-tree):** BIF files now expand as folders in the file tree. Added `bifTypes.ts` (pure `BifEntry` + `BifArchiveReader` interface), `RealBifArchiveReader.ts` (engine-backed, reads via `BIFObject` + resolves names from `KEYManager.Key`), `MockBifArchiveReader.ts` (preview mode data), and `bifArchiveProvider.ts` (real/mock selector). `FileTree.tsx` gained `ArchiveRow` — renders `.bif` files with a chevron toggle, lazy-loads archive contents on expand, and renders named child resources. `Inspector.tsx`'s `BifResourceView` loads GFF content from BIF resources and renders them via `GFFFieldsView`. `isBifContainer()` added to `resourceKinds.ts` + tests. Build + all 25 tests green.

- **feat (feat/forge-template-inspector):** template inspector with field editing + 3D model
  preview. Nine `TemplateSchema` definitions (creature, placeable, door, item, trigger,
  waypoint, sound, store, encounter) with categorized field metadata, each field mapped to
  the proper input widget (text, number, checkbox, dropdown, locstring, vector, orientation,
  struct, list). `TemplateFileLoader.ts` loads standalone `.ut*` files from GameFileSystem
  or ResRef; `TemplateEditor.tsx` routes GFF fields to the matching widget and writes back
  via `GFFField.setValue()`. `TemplateModelPreview.tsx` renders a small THREE.js viewport
  at the inspector bottom with orbital rotation and real MDL/MDX model loading via
  `MDLLoader.loader.load()` → `OdysseyModel3D.FromMDL()` (falls back to a wireframe box on
  error, e.g. in preview mode). `TemplateEditor` loads live 2DA tables for dynamic dropdowns
  (appearance lists, model names) via `KotOR.ResourceLoader.loadResource(ResourceTypes["2da"],
  tableName)`, resolves model resrefs from the 2DA row, and passes them to the preview.
  `Tooltip` shadcn component added for widget help. `Inspector.tsx` routes template
  `SelectionKind` to `TemplateEditor` before the BIF check so BIF archive entries with
  template types get the full editor+preview too. Added `"item"` to `SelectionKind` and
  mapped `.uti` from `"resource"` to `"item"`. Build + all 25 tests green.

### IMPORTANT gotcha — keep engine imports out of unit-tested modules
Jest runs in node; importing `@/KotOR` (the engine) from a module pulls THREE/DOM code and
breaks tests. Keep pure/testable helpers free of engine imports (e.g. `fs/fileTree.ts` has the
logic; `fs/GameFileSystemProvider.ts` does the engine import). The AppleDouble `._*` files
**regenerate** on this volume — `jest.config.js` ignores `/\._`, and `find . -name '._*' -delete`
clears them if git/tests choke.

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

## Change log (continued)

- **feat (feat/forge-archive-tree-generalize):** generalized the BIF-only archive tree to
  support all archive types (`.bif`, `.mod`, `.rim`, `.erf`). Created `archiveTypes.ts`
  (`ArchiveEntry` with `archiveType` discriminator), `RealArchiveReader.ts` (dispatches to
  `BIFObject`/`ERFObject`/`RIMObject`), `MockArchiveReader.ts` (mock entries for all archive
  types), `archiveProvider.ts` (replaces `bifArchiveProvider.ts`). Added `isArchiveContainer()`
  to `resourceKinds.ts` (supersedes `isBifContainer`). Removed old BIF-only files
  (`bifTypes.ts`, `RealBifArchiveReader.ts`, `MockBifArchiveReader.ts`, `bifArchiveProvider.ts`).
  **FileTree.tsx:** `ArchiveRow` now handles all archive types; `.mod`/`.rim` rows have
  separate chevron-click (expand) vs row-click (open module) behavior; `.bif`/`.erf` rows
  toggle archive view on click. **Inspector.tsx:** `ArchiveResourceView` replaces `BifResourceView`,
  archive entries route before template kinds to ensure they load from the archive provider.
  **TemplateEditor.tsx:** updated imports to use new archive types. All 25 tests + webpack build
  green; old BIF-only imports removed.
