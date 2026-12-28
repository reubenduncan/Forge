import { SceneHistory } from "@/apps/forge/scene/SceneHistory";
import type { AreaPathPoint } from "./pathGraph";
import type { ResourcePart } from "./sceneFolder";
import type { GFFObject } from "@/resource/GFFObject";
import type { ModuleData } from "@/apps/forge/module/moduleTypes";

export interface ImportedResource {
  resref: string;
  type: number;
  buffer: Uint8Array;
  part: ResourcePart;
}

export interface EditedResource {
  resref: string;
  type: number;
  gff: GFFObject;
  part?: ResourcePart;
}

export const GIT_LIST_LABELS: Record<string, string> = {
  creature: "Creature List",
  door: "Door List",
  placeable: "Placeable List",
  trigger: "TriggerList",
  encounter: "Encounter List",
  waypoint: "WaypointList",
  sound: "SoundList",
  store: "StoreList",
  camera: "CameraList",
  item: "List",
};

/**
 * Holds the live, in-memory state for the currently open module: the parsed
 * tree data plus the engine GFF objects (IFO/ARE/GIT) that the Inspector
 * (Phase 5) and Scene (Phase 6) read from. Kept out of the Zustand store, which
 * stays plain/serializable.
 *
 * `payload` is intentionally untyped (any) so this module never imports the
 * engine — the real loader stuffs GFFObjects in; consumers cast as needed.
 */
export class ModuleSession {
  static current: ModuleSession | null = null;

  data: ModuleData;
  revision = 0;
  history = new SceneHistory(() => { this.revision++; });
  savedRevision = 0;
  pathGraph?: AreaPathPoint[];
  geometryTextures = new Map<string, { resref: string; type: number; buffer: Uint8Array }>();
  retiredResources = new Set<string>();
  importedResources = new Map<string, ImportedResource>();
  editedResources = new Map<string, EditedResource>();
  /** Engine objects: { archive, ifo, are, git } — see RealModuleLoader. */
  payload: any;

  constructor(data: ModuleData, payload: any = {}) {
    this.data = data;
    this.payload = payload;
  }

  get dirty() {
    return this.revision !== this.savedRevision;
  }

  /** Returns the engine GFFObject for a module-level resource, if loaded. */
  getModuleGFF(kind: "ifo" | "are" | "git"): any | undefined {
    return this.payload?.[kind];
  }

  /**
   * Returns the live GFFStruct for a selected component (rooms come from the
   * ARE 'Rooms' list, everything else from the matching GIT list). Returns
   * undefined in preview / when GFFs aren't loaded.
   */
  getComponentStruct(type: string, index: number): any | undefined {
    try {
      if (type === "room") {
        const are = this.payload?.are;
        if (!are?.RootNode?.hasField?.("Rooms")) return undefined;
        return are.getFieldByLabel("Rooms")?.childStructs?.[index];
      }
      const label = GIT_LIST_LABELS[type];
      const git = this.payload?.git;
      if (!label || !git?.RootNode?.hasField?.(label)) return undefined;
      return git.getFieldByLabel(label)?.childStructs?.[index];
    } catch {
      return undefined;
    }
  }

  static set(session: ModuleSession) {
    ModuleSession.current = session;
  }

  static clear() {
    ModuleSession.current = null;
  }
}
