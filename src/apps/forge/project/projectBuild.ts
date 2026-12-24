import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { compileNssSource } from "@/apps/forge/helpers/ForgeNWScriptCompile";
import type { ModuleResource } from "@/apps/forge/module/moduleExport";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ProjectSession, type BuildFormat, listProjectModules, readProjectModule, projectResourcePart, PROJECT_FILE } from "./projectData";
import { writeProjectFile, removeProjectFile, writeJson, ensureProjectDirectory, readJson } from "./projectDisk";
import { fromProjectGff, toProjectGff, type JsonGff } from "./gffJson";
import { compileJournalTalkTable } from "./journalTalkTable";

async function compileResources(resources: ModuleResource[], global: ModuleResource[] = []) {
  const RT = KotOR.ResourceTypes;
  const local = new Map(resources.map(resource => [resourceKey(resource.resref, resource.type), resource]));
  const shared = new Map(global.map(resource => [resourceKey(resource.resref, resource.type), resource]));
  const decoder = new TextDecoder();
  const readInclude = async (resref: string) => {
    if (resref === "nwscript") return "";
    const key = resourceKey(resref, RT.nss);
    const source = local.get(key) ?? shared.get(key);
    if (source) return decoder.decode(source.buffer);
    const override = KotOR.ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(RT.nss)?.get(resref);
    if (override) return decoder.decode(override);
    const entry = KotOR.KEYManager.Key.getFileKey(resref, RT.nss);
    const bytes = entry && await KotOR.KEYManager.Key.getFileBuffer(entry);
    if (!bytes) throw new Error(`Missing include ${resref}.nss.`);
    return decoder.decode(bytes);
  };
  const failures: string[] = [];
  for (const source of resources.filter(resource => resource.type === RT.nss)) {
    if (source.resref === "nwscript") continue;
    const result = await compileNssSource(decoder.decode(source.buffer), new Map(), { readInclude, skipIncludeOnly: true });
    if (result.skipped) continue;
    if (!result.ok || !result.ncs?.length) {
      failures.push(`${source.resref}.nss — ${result.errors.map(error => error.message ?? String(error)).join("; ") || "No bytecode generated."}`);
      continue;
    }
    const key = resourceKey(source.resref, RT.ncs);
    local.set(key, { resref: source.resref, type: RT.ncs, buffer: result.ncs, part: local.get(key)?.part ?? "companion" });
  }
  if (failures.length) throw new Error(failures.join("\n"));
  return [...local.values()];
}

function packageModule(name: string, format: BuildFormat, resources: ModuleResource[]) {
  const files = new Map<string, Uint8Array>();
  const directory = "build/modules";
  if (format === "mod") {
    const archive = new KotOR.ERFObject();
    for (const { resref, type, buffer } of resources) archive.addResource(resref, type, buffer);
    files.set(`${directory}/${name}.mod`, archive.getExportBuffer());
  } else {
    files.set(`${directory}/${name}.rim`, KotOR.RIMObject.build(resources.filter(resource => projectResourcePart(resource.type) === "main")));
    files.set(`${directory}/${name}_s.rim`, KotOR.RIMObject.build(resources.filter(resource => projectResourcePart(resource.type) === "companion")));
  }
  return files;
}

export async function buildProjectFiles(project: ProjectSession, selected?: string, source?: { format: BuildFormat; resources: ModuleResource[] }) {
  await ensureProjectDirectory(project.target, "build/modules");
  await ensureProjectDirectory(project.target, "build/override");
  const modules = selected ? [selected] : await listProjectModules(project);
  const files = new Map<string, Uint8Array>();
  const globals = await compileResources([...project.globalAssets.values()]);
  const RT = KotOR.ResourceTypes;
  const sharedScripts = globals.filter(resource => resource.type === RT.nss || resource.type === RT.ncs);
  const dialogTable = project.globalAssets.get(resourceKey("dialog", RT.tlk));
  const journal = project.globalAssets.get(resourceKey("global", RT.jrl));
  if (dialogTable && journal) {
    const source = journal.file.endsWith(".json")
      ? await readJson<JsonGff>(project.target, journal.file)
      : toProjectGff(new KotOR.GFFObject(journal.buffer));
    const compiled = compileJournalTalkTable(source, dialogTable.buffer);
    files.set("build/dialog.tlk", compiled.talkTable);
    files.set("build/override/global.jrl", fromProjectGff(compiled.journal).getExportBuffer());
  }
  for (const resource of globals) {
    if (resource.type === RT.nss || resource.type === RT.ncs) continue;
    if (resource.type === RT.tlk && ["dialog", "dialogf"].includes(resource.resref)) {
      const file = `build/${resource.resref}.tlk`;
      if (!files.has(file)) files.set(file, resource.buffer);
      continue;
    }
    const ext = KotOR.ResourceTypes.getKeyByValue(resource.type);
    const file = `build/override/${resource.resref}.${ext}`;
    if (!files.has(file)) files.set(file, resource.buffer);
  }
  for (const name of modules) {
    const { document, resources } = source ? { document: source, resources: source.resources } : await readProjectModule(project, name, true);
    try {
      const compiled = await compileResources(resources, globals);
      // Scripts may be invoked dynamically, so include the shared script library
      // in every module. A module's own script takes precedence as a ResRef pair.
      const localScripts = new Set(compiled.filter(resource => resource.type === RT.nss || resource.type === RT.ncs)
        .map(resource => resource.resref));
      const packaged = [...compiled, ...sharedScripts.filter(resource => !localScripts.has(resource.resref))];
      for (const [file, bytes] of packageModule(name, document.format, packaged)) files.set(file, bytes);
    } catch (error) {
      throw new Error(`Module ${name}\n${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const previous = project.settings.buildOutputs ?? [];
  const owned = (file: string) => /^build\/(modules|override)\/[a-z0-9_]+\.[a-z0-9]+$/i.test(file) || /^build\/dialogf?\.tlk$/i.test(file);
  const selectedOutput = (file: string) => !selected || file.startsWith("build/override/") || /^build\/dialogf?\.tlk$/i.test(file) ||
    [".mod", ".rim", "_s.rim", "_dlg.erf"].some(suffix => file === `build/modules/${selected}${suffix}`);
  for (const [file, bytes] of files) await writeProjectFile(project.target, file, bytes);
  for (const old of previous) {
    if (owned(old) && selectedOutput(old) && !files.has(old)) await removeProjectFile(project.target, old);
  }
  project.settings.buildOutputs = [...new Set([...previous.filter(old => owned(old) && !selectedOutput(old)), ...files.keys()])];
  await writeJson(project.target, PROJECT_FILE, project.settings);
  return modules.length;
}
