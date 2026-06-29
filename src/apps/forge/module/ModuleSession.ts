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

  static set(session: ModuleSession) {
    ModuleSession.current = session;
  }

  static clear() {
    ModuleSession.current = null;
  }
}
