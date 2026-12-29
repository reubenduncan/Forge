# Forge terminal and local API

## Status

The repository now includes a Node-based Forge CLI. Use Node 20 or later and the repository's installed dependencies. Project writes are local to the supplied project.

```bash
scripts/forge capabilities
scripts/forge call --json < request.json
```

The CLI can initialize projects, import MOD and RIM scenes, edit typed resource JSON, convert dialogue and journals, declare globals, compile scripts, build modules, and reopen their archives. `capabilities` is the authoritative list of implemented operations. The rest of the v1 schema describes planned operations. Run `scripts/forge capabilities` once to build the local API bundle, then import `execute(request)` from `dist/forge-cli/index.cjs` for an in-process call.

Build and compile commands use the target installation passed in `gameDir`. The CLI uses case-insensitive lookups for game resource paths and reads only the BIF resources it needs. `project.validate` supports `structure` and `references`. Reference checks currently cover placed templates, attached dialogue, branch indices, and static event and dialogue scripts. `build.inspect` checks archive headers, entry area GFF, bytecode headers and packaged resource identities. Those checks leave in-game behavior for runtime testing.

### Two-module acceptance fixture

```bash
python scripts/forge-story-smoke.py "/path/to/KotOR I"
```

The fixture creates an original checkpoint quest in a temporary project, reuses rooms from the supplied game installation, builds both modules, and writes an archive inspection report and a manual playtest route. Its output lists the temporary folder. The fixture tests compilation and packaged wiring. To run both routes in a hidden KotOR.js window, build the desktop bundles and pass the generated `project` folder to the fixture runner.

```bash
npm run webpack:dev
npm run electron:compile
npx electron scripts/forge-story-runtime.cjs "/path/to/KotOR I" "/tmp/forge-checkpoint-story-XXXXXX/project"
```

The runtime runner verifies both dialogue branches, the permit handoff, the transition into the second built module, and localized journal text. It exercises this fixture specifically. The generic `playtest.run` command and original-game validation remain separate.

| Workflow | Available today | Terminal or API gap |
| --- | --- | --- |
| Project setup and module import | The CLI initializes projects, imports MOD, RIM pairs and extracted scenes, lists modules, and inspects their documents. Forge can also create blank modules from the editor. | Terminal blank-module creation, rename and removal. |
| Author and wire a scene | Project module JSON contains IFO, ARE, GIT and layout. Templates and many resources can be edited as files. The editor supports placement, triggers, encounters, PTH, rooms and room transitions. | Typed instance mutations, permanent placement IDs, cross-module transition wiring, geometry checks and transaction support. Tags and template ResRefs are insufficient to identify duplicate instances. |
| Find and import assets | The CLI indexes KEY resources, extracts native data, JSON GFF, journal YAML and 2DA CSV, and imports typed project resources. | Model dependency packs, media conversion and broader archive indexing through the terminal. |
| Author narrative data | The CLI exposes Ink-style dialogue import/export, journal merge, 2DA import, global declarations and typed module and resource patches. | Deeper target-game diagnostics and manifest steps for typed placement and transitions. Plans can already batch the implemented authoring commands. |
| Compile and package | Forge shares the compiler and build planning between the editor and Node. The CLI stages changes, checks revisions, rolls back failed publication and verifies archive contents. | Rich compiler diagnostics with source locations, reference validation and crash recovery for an interrupted publication. |
| Custom room geometry | Forge exchanges room geometry with Blender and kotorblender, then reloads MDL, MDX and WOK. | A validated file-based import exists as a proposed interface. Headless model export from Blender, navigation checks and repeatable geometry jobs need implementation and verification. |
| Gameplay checks | Editor object script previews and isolated gameplay tests exist. The terminal fixture runner exercises both dialogue branches, inventory, transitions into other project builds, and journal text. | General scenario-driven playtesting with stable placement IDs, traversal inputs and assertions. The original game remains the final compatibility check. |

The Corellia reference project shows the scale Forge already supports. Its local build contains ten numbered module archives plus an untitled module and includes `global.jrl` and `globalcat.2da`. Its coverage and playtest notes describe static checks and manual routes. The presence of those artifacts provides no evidence that every quest branch has passed in the original game.

### Current code and storage

- [Project workflow](../src/apps/forge/project/projectWorkflow.ts) manages the current store and active editor scene. [Project data](../src/apps/forge/project/projectData.ts) reads disk documents and indexes resources. `projectDisk.ts` uses Electron's renderer bridge or browser directory handles.
- [Build planning](../src/apps/forge/project/projectBuild.ts) takes a compiler and game resource resolver. The [CLI composition root](../src/apps/forge/cli/index.ts) supplies Node adapters and a per-request parser. The editor supplies the active game session and its own parser.
- [GFF JSON](../src/apps/forge/project/gffJson.ts), [dialogue conversion](../src/apps/forge/components/Dialogue/dialogueText.ts), [journal YAML](../src/apps/forge/components/Journal/journalYaml.ts), [journal talk tables](../src/apps/forge/project/journalTalkTable.ts), [path graphs](../src/apps/forge/module/pathGraph.ts) and [room connections](../src/apps/forge/module/roomConnections.ts) are the preferred code to reuse. The dialogue format and its limitations are described in [Forge dialogue text](../DIALOGUE-TEXT.md).
- [Gameplay test startup](../src/apps/forge/scene/playRuntime.ts) uses a separate browser runtime. Test variables stay in that session. Declare production globals in `globalcat.2da` and initialize their values in game scripts where needed.

A project targets either `kotor` or `tsl`. Store module documents in `modules/<module>.json`, with `ifo`, `are` and `git` sections containing a ResRef and typed GFF JSON. `Mod_Entry_Area` must identify both the playable ARE and GIT. `ARE.Rooms` is the source of room membership. The layout supplies room positions and order, which WOK transition indices depend on. Preserve the layout's tracks, obstacles and door hooks where present.

Identify assets by scope, type and case-insensitive ResRef. Native files use `<resref>.<ext>`. Serialized GFF files use `<resref>.<ext>.json`. For interchange formats such as Ink, convert to a native or serialized resource before build. Direct edits to typed GFF must preserve labels, field types, struct IDs and localized-string variants. Use the `resourceScopes` longest matching prefix when assigning module ownership. The default conventions are `modules/<module>/...` or type-first folders when configured. Unscoped resources are shared. Duplicate identities in the same scope are errors. The current builder includes the indexed module-scoped assets subject to its geometry and generated-file rules. There is no manually maintained module asset manifest.

Default outputs are `build/modules/<module>.mod` or `<module>.rim` and `<module>_s.rim`, plus `build/override/` and optional `build/dialog.tlk` or `dialogf.tlk`. IFO, ARE and GIT are in the main RIM, with companion resources in `_s.rim`. Shared scripts are packaged into modules and a module's own script pair wins. The build only remaps a journal's inline text into an emitted talk table when the project supplies the base table resource used by that build path.

## v1 contract

[JSON Schema](forge-api.v1.schema.json) defines 47 operations with per-command argument and success-result shapes. Its root validates requests. Use `$defs.response` for CLI/API outputs and `$defs.storyManifest` for declarative projects.

| Domain | Operations |
| --- | --- |
| Setup and discovery | `capabilities`, `project.init`, `project.inspect`, `game.index`, `game.extract` |
| Modules and resources | `module.list`, `module.inspect`, `module.create`, `module.import`, `module.rename`, `module.remove`, `module.patch`, `resource.list`, `resource.inspect`, `resource.create`, `resource.rename`, `resource.import`, `resource.patch`, `resource.remove` |
| Scene and geometry | `scene.list`, `scene.place`, `scene.duplicate`, `scene.move`, `scene.patch`, `scene.remove`, `scene.footprint.set`, `scene.path.set`, `room.inspect`, `room.export-geometry`, `room.place`, `room.move`, `room.remove`, `room.connect`, `room.import-geometry`, `transition.link` |
| Narrative and scripting | `dialogue.import`, `dialogue.export`, `journal.merge`, `table.import`, `globals.declare`, `script.compile`, `story.plan`, `project.apply` |
| Verification and packaging | `project.validate`, `project.build`, `build.inspect`, `playtest.run` |

The local API should expose a single entry point, `execute(request, context)`, with the same request, result and error values as the CLI. Context supplies filesystem access, an authorized game directory, optional progress reporting and cancellation. Each call takes an explicit project root and initializes the matching game context. A long-lived host must isolate different projects' caches and script parsers. A command-line adapter can expose each operation as space-separated components or read the exact request envelope. A local plugin, MCP server or application can use the same dispatcher without introducing an HTTP service.

Terminal build example

```bash
scripts/forge call --json <<'JSON'
{
  "version": 1,
  "operation": "project.build",
  "project": "/work/corellia",
  "gameDir": "/games/KotOR",
  "arguments": { "module": "cor005", "format": "mod" }
}
JSON
```

Proposed response example

```json
{
  "version": 1,
  "operation": "project.validate",
  "ok": false,
  "error": { "code": "VALIDATION_FAILED", "message": "Unresolved dialogue condition." },
  "diagnostics": [{
    "severity": "error",
    "code": "MISSING_SCRIPT",
    "message": "Provide check_pass.nss or check_pass.ncs.",
    "module": "cor005",
    "resource": { "resref": "check_pass", "type": "ncs" }
  }]
}
```

### Contract semantics

- `forge call --json` consumes one request on stdin and writes one JSON result to stdout. Human progress belongs on stderr. Stable exit codes are `0` success, `2` malformed or unsupported request, `3` missing input or conflict, `4` validation or build failure, `5` gameplay assertion failure and `1` other IO or runtime failure. Diagnose each actionable resource independently when a batch can continue checking.
- The game directory is read-only. Project paths are relative to the project and resolved without escaping it. Imports and explicit exports may refer to authorized external paths. A project build never installs into the game. A launcher-only path or browser permission is not a substitute for the game's resources during stock resolution.
- `revision` is a hash of the ordered project input paths and contents. Exclude generated outputs and volatile manifest fields such as `lastModule` and `buildOutputs`. A stale `expectRevision` or plan revision fails before changes. Writes take a per-project lock and stage files before publishing. Build outputs and the output ledger publish together, with rollback on failure. `dryRun` validates and returns predicted effects without publishing outputs. For a build dry run, artifact hashes describe staged bytes.
- Resource mutation uses typed identities. Within a module, resolve module-local project resources before shared project resources, then authorized game resources as specified by the adapter. Inspect exposes the selected source. A mutation that would make inbound references ambiguous or unresolved fails and identifies them.
- Placement IDs are Forge-only identities. They survive list reordering and stay outside native GIT fields. A scene placement may return a scope-local `clientId` mapping. Within a plan, `bind` names an operation's newly created placement, and later steps may use `@name` in a placement ID. ResRefs remain explicit. Positions are game-world coordinates unless a command specifies another frame. API angles are degrees. Footprint vertices are relative to the instance origin. PTH links are undirected and expressed once per pair. WOK connections use explicit room edge indices and persist reciprocal targets.
- Journal merges key categories by plot tag and states by numeric ID. Preserve existing localization and structured fields unless the operation explicitly replaces them. Ink imports preserve the supported story graph and script links. Validate condition entry points, action entry points and target-game limitations. Module transitions require an existing target module and a valid destination tag.
- `story.plan` reads a manifest whose typed steps are the same mutations used for individual authoring commands. It returns a plan anchored to a project revision. `project.apply` publishes the plan as one transaction and reports generated IDs and changed paths. Artifacts from build and external export report their byte sizes and content hashes.
- `project.validate` runs progressively deeper checks. Structure covers formats, labels, identities and list bounds. References cover unresolved scripts, dialogue branches, templates, globals, quest states, transition destinations and model companions. Release additionally checks packaged closure, localization, trigger polygons, walkmesh connections and PTH alignment. Dynamic NWScript lookups require an explicit expectation or a scenario when static proof is unavailable.
- `playtest.run` consumes a completed build, uses temporary runtime state and returns events and assertion results. It should support a fixed time step and supplied seed where the runtime permits it. It exercises KotOR.js behavior. Original-game validation still requires launching the original engine and following or observing the requested route.

### Running plans now

`story.plan` checks the manifest and resolves its source paths relative to the manifest file. `project.apply` takes the returned plan under `arguments.plan` and executes its steps against a staged copy. It publishes the resulting files only after all steps succeed and the project revision still matches. Use `dryRun: true` to see changed paths without publication. The current dispatcher accepts implemented authoring operations in the plan. Placement bindings and scenario execution remain planned.

## Implementation order and acceptance

1. **Headless core, implemented.** The terminal path built a KotOR module, a TSL RIM pair, and the two-module smoke fixture. Archive inspection reopened GFF and NCS, and a missing include failed before publication.
2. **Authoring primitives.** Add structured resource import, module and scene mutations, stable placement IDs, dialogue and journal conversion, globals and 2DA operations. Run a generated project through Forge's existing editor and round-trip it back to disk. Confirm duplicate instances remain independently addressable.
3. **Storyline and navigation.** Add plan/apply, cross-module link validation, stock and custom geometry adapters and graph checks. Acceptance is an original two-module greybox quest with one entry conversation, two conditional outcomes, an item handoff, both journal outcomes, a persistent global and a traversable module transition. Build with zero unresolved references and verify packaged contents.
4. **Runtime verification.** The dedicated runner verifies both branches of the smoke fixture in KotOR.js. Generalize it to arbitrary scenarios with checks for revisits, movement, transfer and final state, then smoke-test the same archives in the target original game.

A complete terminal acceptance test starts with a new project directory and authorized stock data. It ends with compiled module archives, a release validation report, scripted branch results and a short original-engine test route. The terminal workflow runs from the shell.
