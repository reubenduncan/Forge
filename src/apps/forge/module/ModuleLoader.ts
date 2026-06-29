import type { ModuleData } from "@/apps/forge/module/moduleTypes";

export type ModuleContainer = "mod" | "rim";

/** Loads a module's components from a .mod/.rim into ModuleData + ModuleSession. */
export interface ModuleLoader {
  load(
    modulePath: string,
    name: string,
    container: ModuleContainer
  ): Promise<ModuleData>;
}
