import { ProjectSession } from "@/apps/forge/project/projectData";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { readProjectFile } from "@/apps/forge/project/projectDisk";
import { readGlobalAsset, readIndexedProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { readModuleAsset } from "@/apps/forge/module/moduleAssets";
import * as KotOR from "@/KotOR";
import type { ForgeSelection } from "@/apps/forge/store/forgeStore";
import type { ArchiveEntry } from "./archiveTypes";
import { getArchiveProvider } from "./archiveProvider";

export type ResourceEntry = Pick<ArchiveEntry, "name" | "path" | "ext"> & Partial<ArchiveEntry> & {
  isArchiveEntry?: boolean;
  moduleAsset?: boolean;
  projectAsset?: boolean;
  projectFile?: boolean;
  projectModuleName?: string;
  projectResourcePath?: string;
  projectResourceModule?: string;
};

export async function readSelectedResource(entry: ResourceEntry) {
  if (entry.projectFile) {
    const project = ProjectSession.current;
    if (!project) throw new Error("Open a project first.");
    return readProjectFile(project.target, entry.path);
  }
  if (entry.projectAsset) return readGlobalAsset(entry.resRef, entry.resType);
  if (entry.moduleAsset) {
    if (entry.projectResourceModule && (entry.projectResourceModule !== ModuleSession.current?.data.name || ModuleSession.current?.data.memoryScene)) {
      return readIndexedProjectAsset(entry.resRef, entry.resType, entry.projectResourceModule);
    }
    return readModuleAsset(entry.resRef, entry.resType).catch(error => {
      if (!entry.projectResourcePath) throw error;
      return readIndexedProjectAsset(entry.resRef, entry.resType, entry.projectResourceModule);
    });
  }
  return entry.isArchiveEntry
    ? getArchiveProvider().readResource(entry as ArchiveEntry)
    : KotOR.GameFileSystem.readFile(entry.path);
}

export function selectionResource(selection: ForgeSelection | null) {
  const entry = selection?.data as ResourceEntry | undefined;
  return entry?.path && entry.name && typeof entry.ext === "string" ? entry : undefined;
}

export async function readModelPair(entry: ResourceEntry) {
  const extension = entry.ext.toLowerCase();
  const other = extension === "mdl" ? "mdx" : "mdl";
  const resref = entry.resRef ?? entry.name.replace(/\.[^.]+$/, "").toLowerCase();
  const sister = async () => {
    if (entry.projectFile) {
      return readSelectedResource({ ...entry, path: entry.path.replace(/\.[^.]+$/, `.${other}`) });
    } else if (entry.projectAsset) {
      try { return readGlobalAsset(resref, KotOR.ResourceTypes[other]); } catch { /* fall through */ }
    } else if (entry.moduleAsset) {
      const sameModule = !entry.projectResourceModule || (entry.projectResourceModule === ModuleSession.current?.data.name && !ModuleSession.current?.data.memoryScene);
      const bytes = sameModule ? await readModuleAsset(resref, KotOR.ResourceTypes[other]).catch((): undefined => undefined) : undefined;
      if (bytes) return bytes;
      if (entry.projectResourcePath) {
        const indexed = await readIndexedProjectAsset(resref, KotOR.ResourceTypes[other], entry.projectResourceModule).catch((): undefined => undefined);
        if (indexed) return indexed;
      }
    } else if (entry.isArchiveEntry) {
      const provider = getArchiveProvider();
      const contents = await provider.listContents(entry.archivePath, entry.archiveType);
      const matching = contents.find(resource => resource.ext === other && resource.resRef.toLowerCase() === resref.toLowerCase());
      if (matching) return provider.readResource(matching);
    } else {
      const bytes = await KotOR.GameFileSystem.readFile(entry.path.replace(/\.[^.]+$/, `.${other}`)).catch((): undefined => undefined);
      if (bytes) return bytes;
    }
    return KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes[other], resref.toLowerCase());
  };
  const [selected, companion] = await Promise.all([readSelectedResource(entry), sister()]);
  const [mdl, mdx] = extension === "mdl" ? [selected, companion] : [companion, selected];
  if (!mdl?.length || !mdx) throw new Error("This model needs a matching MDL and MDX pair.");
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
}
