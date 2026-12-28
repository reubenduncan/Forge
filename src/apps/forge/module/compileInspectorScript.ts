import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { compileNssSource } from "@/apps/forge/helpers/ForgeNWScriptCompile";
import { ProjectSession, findResourceFile, readAsset, validResref } from "@/apps/forge/project/projectData";
import { saveProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { ModuleSession } from "./ModuleSession";
import { readModuleAsset, updateModuleResource } from "./moduleAssets";

export async function readScriptResource(resref: string, type: number, module?: string, session?: ModuleSession) {
  if (session && session === ModuleSession.current) {
    const local = await readModuleAsset(resref, type).catch((): undefined => undefined);
    if (local?.length) return local;
  }
  const project = ProjectSession.current;
  const indexed = project && (findResourceFile(project, resref, type, module) ??
    (module ? findResourceFile(project, resref, type) : undefined));
  if (indexed) return (await readAsset(project.target, indexed.file)).buffer;
  const override = KotOR.ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(type)?.get(resref);
  if (override?.length) return override;
  const key = KotOR.KEYManager.Key;
  const entry = key?.getFileKey(resref, type);
  const bytes = entry && await key.getFileBuffer(entry);
  if (bytes?.length) return bytes;
  throw new Error(`Could not find ${resref}.${KotOR.ResourceTypes.getKeyByValue(type)}.`);
}

export async function compileInspectorScript(source: string, path: string | undefined, resref: string, inMemory: boolean) {
  const project = ProjectSession.current;
  const session = ModuleSession.current;
  const module = (path && project?.resourceFiles.get(path)?.module) || (inMemory ? session?.data.name : undefined);
  if (!validResref(resref) || (!path && !inMemory)) throw new Error("This source has no writable KotOR resource name.");
  const { nss, ncs } = KotOR.ResourceTypes;
  const decoder = new TextDecoder();
  const result = await compileNssSource(source, new Map(), {
    readInclude: async reference => reference === "nwscript" ? "" : decoder.decode(
      await readScriptResource(reference, nss, module, module && session?.data.name === module ? session : undefined)),
  });
  if (!result.ok || !result.ncs?.length) {
    throw new Error(result.errors.map(error => {
      const line = error.offender?.source?.first_line ?? error.statement?.source?.first_line;
      return (line ? `Line ${line} — ` : "") + (error.message ?? String(error));
    }).join("\n") || "Compilation produced no bytecode.");
  }
  if (ProjectSession.current !== project || (inMemory && ModuleSession.current !== session)) {
    throw new Error("The active project or scene changed during compilation.");
  }
  if (inMemory) updateModuleResource(resref, ncs, result.ncs);
  else await saveProjectAsset(resref, ncs, result.ncs, module);
  return `${resref}.ncs`;
}
