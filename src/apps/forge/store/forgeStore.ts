import type { ModuleContainer } from "@/apps/forge/module/ModuleLoader";
import { create } from "zustand";
import type { ModuleData } from "@/apps/forge/module/moduleTypes";

/**
 * Cross-pane UI state for the Forge-first shell.
 *
 * This intentionally holds only *UI / selection* state. Engine + heavy resource
 * state still lives on `ForgeState` / `KotOR.GameState` and the `Forge*` module
 * classes — the store references them by id/handle rather than duplicating them.
 */

export type GameKey = "kotor" | "tsl";

/** What kind of thing is currently selected (drives the Inspector). */
export type SelectionKind =
  | "module"        // top-level module entry (.ifo/.are summary)
  | "area"          // an ARE/GIT area
  | "creature"
  | "door"
  | "placeable"
  | "trigger"
  | "waypoint"
  | "sound"
  | "store"
  | "encounter"
  | "camera"
  | "item"
  | "room"
  | "gff"           // a generic GFF resource (.ifo/.are/.git/.utc/...)
  | "model"         // mdl/mdx
  | "texture"       // tpc/tga/dds
  | "resource";     // any other file resource

export interface ForgeSelection {
  kind: SelectionKind;
  /** Stable id for the selection (resref, tree-node id, or object id). */
  id: string;
  /** Human-readable label for headers. */
  label?: string;
  /**
   * Opaque payload the Inspector knows how to render for this kind
   * (e.g. a ForgeGameObject, an EditorFile, a GFF struct, …).
   */
  data?: unknown;
  inspectorOnly?: boolean;
}

export interface OpenModuleInfo {
  /** Reference URI / disk path of the .mod or .rim that was opened. */
  path: string;
  /** Module resref (filename without extension), used by GameState.LoadModule. */
  name: string;
  /** Source container type. */
  container: ModuleContainer;
  directoryHandle?: FileSystemDirectoryHandle;
  readArchive?: (file: string) => Promise<Uint8Array>;
}

export interface ForgeStore {
  // --- App lifecycle ---
  appReady: boolean;
  setAppReady: (ready: boolean) => void;

  // --- Game directory + version ---
  gameDir: string | null;
  gameKey: GameKey;
  setGameDir: (dir: string | null) => void;
  setGameKey: (key: GameKey) => void;

  // --- Settings dialog ---
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;

  projectPath: string | null;
  projectName: string;
  projectRevision: number;
  projectBusy: boolean;
  setProjectInfo: (path: string, name: string) => void;
  refreshProject: () => void;
  setProjectBusy: (busy: boolean) => void;

  // --- Open module ---
  openModule: OpenModuleInfo | null;
  setOpenModule: (mod: OpenModuleInfo | null) => void;

  /** Parsed module components (set by ModuleTree after loading). */
  moduleData: ModuleData | null;
  setModuleData: (data: ModuleData | null) => void;

  // --- Selection (drives the Inspector) ---
  selection: ForgeSelection | null;
  setSelection: (selection: ForgeSelection | null) => void;
  clearSelection: () => void;

  footprintGeometryEdit: { uuid: string; vertex: number } | null;
  setFootprintGeometryEdit: (edit: ForgeStore["footprintGeometryEdit"]) => void;

  // --- Play-test mode ---
  playMode: boolean;
  setPlayMode: (playing: boolean) => void;
  togglePlay: () => void;
}

export const useForgeStore = create<ForgeStore>((set) => ({
  appReady: false,
  setAppReady: (appReady) => set({ appReady }),

  gameDir: null,
  gameKey: "kotor",
  setGameDir: (gameDir) => set({ gameDir }),
  setGameKey: (gameKey) => set({ gameKey }),

  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  projectPath: null,
  projectName: "",
  projectRevision: 0,
  projectBusy: false,
  setProjectInfo: (projectPath, projectName) => set({ projectPath, projectName }),
  refreshProject: () => set(state => ({ projectRevision: state.projectRevision + 1 })),
  setProjectBusy: (projectBusy) => set({ projectBusy }),

  openModule: null,
  setOpenModule: (openModule) =>
    set({ openModule, selection: null, moduleData: null, footprintGeometryEdit: null }),

  moduleData: null,
  setModuleData: (moduleData) => set({ moduleData }),

  selection: null,
  setSelection: (selection) => set(state => ({
    selection, footprintGeometryEdit: state.selection?.id === selection?.id ? state.footprintGeometryEdit : null,
  })),
  clearSelection: () => set({ selection: null, footprintGeometryEdit: null }),
  footprintGeometryEdit: null,
  setFootprintGeometryEdit: (footprintGeometryEdit) => set({ footprintGeometryEdit }),

  playMode: false,
  setPlayMode: (playMode) => set({ playMode, footprintGeometryEdit: null }),
  togglePlay: () => set((s) => ({ playMode: !s.playMode, footprintGeometryEdit: null })),
}));
