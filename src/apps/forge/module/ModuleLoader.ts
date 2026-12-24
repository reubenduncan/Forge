import type { ModuleData } from "@/apps/forge/module/moduleTypes";

export type ModuleContainer = "mod" | "rim" | "folder" | "new" | "project";

/** Loads a module's components from a .mod/.rim into ModuleData + ModuleSession. */
export interface ModuleLoader {
  load(
    modulePath: string,
    name: string,
    container: ModuleContainer,
    signal?: AbortSignal,
    directoryHandle?: FileSystemDirectoryHandle,
    readArchive?: (file: string) => Promise<Uint8Array>
  ): Promise<ModuleData>;
}
