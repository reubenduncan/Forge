import type { ModuleData } from "@/apps/forge/module/moduleTypes";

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
  /** Engine objects: { archive, ifo, are, git } — see RealModuleLoader. */
  payload: any;

  constructor(data: ModuleData, payload: any = {}) {
    this.data = data;
    this.payload = payload;
  }

  /** GIT list labels per component type (duck-typed; no engine import here). */
  private static GIT_LABELS: Record<string, string> = {
    creature: "Creature List",
    door: "Door List",
    placeable: "Placeable List",
    trigger: "TriggerList",
    encounter: "Encounter List",
    waypoint: "WaypointList",
    sound: "SoundList",
    store: "StoreList",
    camera: "CameraList",
  };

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
      const label = ModuleSession.GIT_LABELS[type];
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
