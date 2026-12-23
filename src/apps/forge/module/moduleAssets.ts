import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { ModuleSession, type EditedResource, type ImportedResource } from "./ModuleSession";
import { resourceKey } from "./moduleExport";
import { isMainResource } from "./sceneFolder";

// Loose Odyssey resources. Archives, game saves, and interchange files use
// their existing, separate open/import workflows.
const extensions = new Set((
  "2da are bik bmu cam dds dlg dwk fac gff gic git gui ifo itp jrl lip ltr lyt " +
  "mdl mdx mve ncs nss pth ptm ptt pwk ssf tga tlk tpc txi uti utc utd ute utm utp uts utt utw vis wav wok"
).split(" "));

export const moduleAssetFileFilter = [...extensions].map(extension => `.${extension}`).join(",");

function moduleArchives(session: ModuleSession): (KotOR.RIMObject | KotOR.ERFObject)[] {
  const scene = getSceneController().module;
  return (scene?.area?.git === session.payload.git ? scene?.archives : undefined) ??
    session.payload.archives ?? [session.payload.archive, session.payload.dialogueArchive].filter(Boolean);
}

function archiveEntries(archive: KotOR.RIMObject | KotOR.ERFObject) {
  return archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
}

export function listModuleAssets(session: ModuleSession) {
  const assets = new Map<string, { resref: string; type: number; ext: string; name: string }>();
  const add = (resref: string, type: number) => {
    const key = resourceKey(resref, type);
    const ext = KotOR.ResourceTypes.getKeyByValue(type);
    if (assets.has(key) || session.retiredResources.has(key) || !ext) return;
    assets.set(key, { resref, type, ext, name: `${resref}.${ext}` });
  };
  for (const { resref, type } of session.editedResources.values()) add(resref, type);
  for (const { resref, type } of session.importedResources.values()) add(resref, type);
  for (const archive of moduleArchives(session)) {
    for (const entry of archiveEntries(archive)) add(entry.resRef.toLowerCase(), entry.resType);
  }
  return [...assets.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function readModuleAsset(resref: string, type: number) {
  const session = ModuleSession.current;
  const key = resourceKey(resref, type);
  if (!session || session.retiredResources.has(key)) throw new Error("The module resource is no longer available.");
  const edited = session.editedResources.get(key);
  if (edited) return edited.gff.getExportBuffer();
  const imported = session.importedResources.get(key);
  if (imported) return imported.buffer;
  const archive = moduleArchives(session).find(archive => archive.hasResource(resref, type));
  if (!archive) throw new Error("The module resource is no longer available.");
  return archive.getResourceBufferByResRef(resref, type);
}

export function updateModuleScriptSource(session: ModuleSession, resref: string, text: string) {
  if (!session || session !== ModuleSession.current || useForgeStore.getState().playMode) {
    throw new Error("The active scene changed before the script could be updated.");
  }
  updateModuleResource(resref, KotOR.ResourceTypes.nss, new TextEncoder().encode(text));
}

export function updateModuleResource(resref: string, type: number, buffer: Uint8Array) {
  const session = ModuleSession.current;
  if (!session || useForgeStore.getState().playMode) throw new Error("No editable module is open.");
  const key = resourceKey(resref, type);
  if (session.retiredResources.has(key)) throw new Error("This script is no longer in the scene.");
  const previous = session.importedResources.get(key);
  session.importedResources.set(key, { resref, type, buffer, part: previous?.part ?? "companion" });
  KotOR.ResourceLoader.CacheScopes[CacheScope.MODULE].get(type)?.set(resref, buffer);
  session.revision++;
}

export async function importModuleAssets(files: readonly File[]) {
  const session = ModuleSession.current;
  const module = getSceneController().module;
  const store = useForgeStore.getState();
  if (!session || !module || module.area.git !== session.payload.git || store.playMode) {
    throw new Error("Wait for the scene to load and exit play mode before importing assets.");
  }
  if (!files.length) return 0;

  const RT = KotOR.ResourceTypes;
  const imported = await Promise.all(files.map(async file => {
    const match = /^([a-z0-9_]{1,16})\.([a-z0-9]+)$/i.exec(file.name);
    if (!match || !extensions.has(match[2].toLowerCase())) {
      throw new Error(`${file.name} needs a supported KotOR extension and a ResRef of 1–16 letters, numbers, or underscores.`);
    }
    const resref = match[1].toLowerCase();
    const extension = match[2].toLowerCase();
    const type: number = RT[extension];
    const buffer = new Uint8Array(await file.arrayBuffer());
    if (!buffer.length && extension !== "mdx" && extension !== "nss") throw new Error(`${file.name} is empty.`);
    const gffType = ["dlg", "jrl", "are", "git", "ifo", "pth", "fac", "gui", "ptm", "ptt",
      "uti", "utc", "utd", "ute", "utm", "utp", "uts", "utt", "utw"].includes(extension);
    if (gffType && (buffer.length < 56 ||
        new TextDecoder().decode(buffer.subarray(0, 8)).trim() !== `${extension.toUpperCase()} V3.2`)) {
      throw new Error(`${file.name} is not a binary KotOR ${extension.toUpperCase()} resource.`);
    }
    const asset: ImportedResource = {
      resref, type, buffer, part: isMainResource(type) ? "main" : "companion",
    };
    if (type === RT.dlg && !new KotOR.GFFObject(buffer).RootNode) {
      throw new Error(`${file.name} has no dialogue root.`);
    }
    return { key: resourceKey(resref, type), asset, edit: undefined as EditedResource | undefined, name: `${resref}.${extension}` };
  }));

  if (session !== ModuleSession.current || module !== getSceneController().module || useForgeStore.getState().playMode) {
    throw new Error("The active scene changed while the files were being read.");
  }

  const occupied = new Set(listModuleAssets(session).map(asset => resourceKey(asset.resref, asset.type)));
  for (const { resref, type } of session.geometryTextures.values()) occupied.add(resourceKey(resref, type));
  for (const room of module.area.rooms) {
    for (const type of [RT.mdl, RT.mdx, RT.wok]) occupied.add(resourceKey(room.roomName, type));
  }
  const { ifoResref, areResref, gitResref } = session.data;
  occupied.add(resourceKey(ifoResref, RT.ifo));
  occupied.add(resourceKey(gitResref, RT.git));
  for (const type of [RT.are, RT.lyt, RT.vis, RT.pth]) occupied.add(resourceKey(areResref, type));

  const cache = KotOR.ResourceLoader.CacheScopes[CacheScope.MODULE];
  const before = new Map<string, Uint8Array>();
  const previousImports = new Map<string, ImportedResource>();
  const retired = new Set(session.retiredResources);
  for (const { key, name, asset } of imported) {
    if (occupied.has(key)) throw new Error(`The module or import selection already contains ${name}.`);
    occupied.add(key);
    const previousImport = session.importedResources.get(key);
    if (previousImport) previousImports.set(key, previousImport);
    const previous = cache.get(asset.type)?.get(asset.resref);
    if (previous) before.set(key, previous);
  }

  const modelsChanged = imported.some(({ asset }) => asset.type === RT.mdl || asset.type === RT.mdx);
  const refresh = () => useForgeStore.getState().setModuleData({ ...session.data });
  const add = () => {
    for (const { key, asset, edit } of imported) {
      session.retiredResources.delete(key);
      session.importedResources.set(key, asset);
      if (edit) session.editedResources.set(key, edit);
      cache.get(asset.type)?.set(asset.resref, asset.buffer);
    }
    if (modelsChanged) KotOR.MDLLoader.loader.reset();
    refresh();
  };
  const remove = () => {
    for (const file of imported) {
      const { key, asset } = file;
      const previousImport = previousImports.get(key);
      if (previousImport) session.importedResources.set(key, previousImport);
      else session.importedResources.delete(key);
      file.edit = session.editedResources.get(key);
      session.editedResources.delete(key);
      if (retired.has(key)) session.retiredResources.add(key);
      const previous = before.get(key);
      if (previous) cache.get(asset.type)?.set(asset.resref, previous);
      else cache.get(asset.type)?.delete(asset.resref);
    }
    if (modelsChanged) KotOR.MDLLoader.loader.reset();
    const selection = useForgeStore.getState().selection;
    if (imported.some(file => selection?.id === `module-asset:${file.name}` ||
        (file.asset.type === RT.dlg && selection?.id === `module-dlg:${file.asset.resref}`))) {
      useForgeStore.getState().clearSelection();
    }
    refresh();
  };
  add();
  session.history.record({ label: `Import ${imported.length} module asset(s)`, undo: remove, redo: add });
  return imported.length;
}
