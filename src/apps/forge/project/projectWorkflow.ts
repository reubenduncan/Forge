import { validNativeResref } from "@/apps/forge/module/moduleResource";
import { showToast } from "@/apps/common/notifications/toast";
import { compileNssSource } from "@/apps/forge/helpers/ForgeNWScriptCompile";
import { buildProjectFiles } from "./projectBuild";
import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { useForgeStore, type OpenModuleInfo } from "@/apps/forge/store/forgeStore";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { createSceneSession } from "@/apps/forge/module/newScene";
import { collectResources, resourceKey, type ModuleResource } from "@/apps/forge/module/moduleExport";
import { readSceneFolder, isMainResource } from "@/apps/forge/module/sceneFolder";
import { ProjectSession, loadGlobalAssets, PROJECT_FILE, type ProjectSettings, type BuildFormat, listProjectModules, readProjectModule, readModuleDocument, writeProjectModule, readAsset, writeAsset, validResref, assetIdentity, refreshResourceIndex, findResourceFile, defaultResourceDirectory, resourceScope, ignoredResourcePath, projectResourceFilename } from "./projectData";
import { listProjectDirectory, ensureProjectDirectory, readProjectFile, readJson, writeJson, removeProjectFile, writeProjectFile, renameProjectEntry, deleteProjectEntry, validateProjectEntryName } from "./projectDisk";

const pendingGlobalWrites = new WeakMap<ProjectSession, Promise<void>>();

async function busy<T>(action: () => Promise<T>) {
  const store = useForgeStore.getState();
  if (store.projectBusy || store.playMode) throw new Error("Wait for the current operation to finish.");
  store.setProjectBusy(true);
  try {
    if (ProjectSession.current) await pendingGlobalWrites.get(ProjectSession.current);
    return await action();
  }
  finally { useForgeStore.getState().setProjectBusy(false); }
}

function requireProject() {
  const project = ProjectSession.current;
  if (!project) throw new Error("Open a project first.");
  return project;
}

function refreshProject() {
  useForgeStore.getState().refreshProject();
}

async function saveActiveModule(format?: BuildFormat) {
  const project = requireProject();
  await syncProjectSettings(project);
  const session = ModuleSession.current;
  if (!session || (!session.payload.projectModule && !session.data.memoryScene)) throw new Error("Wait for the module to load.");
  const revision = session.revision;
  const name = session.data.name;
  if (session.data.memoryScene) {
    await refreshResourceIndex(project);
    const replacing = project.moduleNames.has(name);
    if (replacing && !window.confirm(`Replace the project module ${name} with this scene?`)) return false;
    const resources = await collectResources(session);
    const retired = new Set([...session.retiredResources, ...[...project.resourceFiles.values()]
      .filter(asset => asset.module === name).map(asset => resourceKey(asset.resref, asset.type))]);
    session.payload.projectDocument = await writeProjectModule(project, name, resources, format ?? session.payload.format, retired);
    session.payload.projectResources = resources;
    session.payload.projectModule = true;
    session.savedRevision = revision;
    session.data = { ...session.data, memoryScene: false };
    useForgeStore.getState().setModuleData(session.data);
    project.settings.lastModule = name;
    await writeJson(project.target, PROJECT_FILE, project.settings);
    refreshProject();
    return true;
  }
  const document = await readModuleDocument(project, name);
  if (!session.dirty) {
    if (format) await writeJson(project.target, `modules/${name}.json`, { ...document, format });
    refreshProject();
    return true;
  }
  const loaded = session.payload.projectDocument;
  if (loaded && JSON.stringify({ ...loaded, format: document.format }) !== JSON.stringify(document)) {
    throw new Error(`The module JSON for ${name} changed on disk. Reopen the module before saving scene edits.`);
  }
  const resources = await collectResources(session);
  const baseline = new Map<string, ModuleResource>(
    (session.payload.projectResources ?? []).map((resource: ModuleResource) => [resourceKey(resource.resref, resource.type), resource])
  );
  const RT = KotOR.ResourceTypes;
  const changed = resources.filter(resource => {
    if ([RT.ifo, RT.are, RT.git, RT.lyt].includes(resource.type)) return true;
    const before = baseline.get(resourceKey(resource.resref, resource.type))?.buffer;
    return !before || before.length !== resource.buffer.length || before.some((byte, i) => byte !== resource.buffer[i]);
  });
  session.payload.projectDocument = await writeProjectModule(project, name, changed, format ?? document.format, new Set(session.retiredResources));
  session.payload.projectResources = resources;
  session.savedRevision = revision;
  refreshProject();
  return true;
}

async function prepareSceneSwitch() {
  const session = ModuleSession.current;
  if (!session?.dirty) return true;
  if (session.data.memoryScene) return window.confirm("Discard unsaved edits to the open scene?");
  return saveActiveModule();
}

async function syncProjectSettings(project: ProjectSession) {
  const settings = await readJson<ProjectSettings>(project.target, PROJECT_FILE);
  const state = useForgeStore.getState();
  if (settings.version !== 1 || settings.game !== state.gameKey || typeof settings.name !== "string") {
    throw new Error("The project settings file contains an unsupported format or game.");
  }
  project.settings = settings;
  if (ProjectSession.current === project && state.projectName !== settings.name) {
    state.setProjectInfo(state.projectPath, settings.name);
  }
}

async function selectModule(name: string) {
  const project = requireProject();
  const state = useForgeStore.getState();
  await syncProjectSettings(project);
  project.settings.lastModule = name;
  await writeJson(project.target, PROJECT_FILE, project.settings);
  state.setOpenModule({ name, path: `modules/${name}.json`, container: "project" });
  state.setSelection({ kind: "module", id: `module:${name}`, label: name });
}

async function createModuleFile(project: ProjectSession, name: string) {
  const session = createSceneSession(name);
  const RT = KotOR.ResourceTypes;
  const resources: ModuleResource[] = [
    { resref: "module", type: RT.ifo, buffer: session.payload.ifo.getExportBuffer(), part: "main" },
    { resref: name, type: RT.are, buffer: session.payload.are.getExportBuffer(), part: "main" },
    { resref: name, type: RT.git, buffer: session.payload.git.getExportBuffer(), part: "main" },
    { resref: name, type: RT.lyt, buffer: session.payload.layout.export(), part: "main" },
    { resref: name, type: RT.pth, buffer: session.payload.pth.getExportBuffer(), part: "main" },
  ];
  await writeProjectModule(project, name, resources, "mod");
}

async function reloadProjectAssets(project: ProjectSession) {
  await loadGlobalAssets(project);
  const cache = KotOR.ResourceLoader.CacheScopes[CacheScope.PROJECT];
  cache.forEach(resources => resources.clear());
  for (const asset of project.globalAssets.values()) cache.get(asset.type)?.set(asset.resref, asset.buffer);
  KotOR.MDLLoader.loader.reset();
}

export async function refreshProjectAssets() {
  return busy(async () => {
    const project = requireProject();
    await pendingGlobalWrites.get(project);
    await syncProjectSettings(project);
    await reloadProjectAssets(project);
    refreshProject();
  });
}

function withinPath(file: string, parent: string) {
  return file === parent || file.startsWith(parent + "/");
}

/** Change a project entry on disk, preserving resource scopes and rebuilding the index. */
export async function editProjectEntry(relative: string, newName?: string) {
  return busy(async () => {
    const project = requireProject();
    if ([PROJECT_FILE, "modules"].includes(relative.toLowerCase())) throw new Error("This entry is required by the project.");
    const parent = relative.split("/").slice(0, -1).join("/");
    const basename = relative.split("/").pop();
    if (newName !== undefined) {
      validateProjectEntryName(newName);
      if (newName === basename) return;
    }
    const entries = await listProjectDirectory(project.target, parent);
    const source = entries.find(entry => entry.name === basename);
    if (!source) throw new Error("The project entry no longer exists.");
    if (newName && entries.some(entry => entry.name !== basename && entry.name.toLowerCase() === newName.toLowerCase())) {
      throw new Error(`An entry named ${newName} already exists.`);
    }
    const module = !source.directory && /^modules\/([a-z0-9_]{1,16})\.json$/i.exec(relative)?.[1].toLowerCase();
    const renamedModule = module && newName ? /^([a-z0-9_]{1,16})\.json$/.exec(newName)?.[1] : undefined;
    if (module && newName && !renamedModule) throw new Error("Use a lowercase module ResRef followed by .json.");
    const destination = newName ? (parent ? `${parent}/${newName}` : newName) : undefined;
    const mapPath = (file: string) => withinPath(file, relative)
      ? destination && destination + file.slice(relative.length) : file;
    const mapModule = (name?: string) => module && name === module ? renamedModule || undefined : name;

    await syncProjectSettings(project);
    if (ModuleSession.current?.dirty && !ModuleSession.current.data.memoryScene) await saveActiveModule();
    await refreshResourceIndex(project);
    const indexed = project.resourceFiles.get(relative);
    if (indexed && newName) {
      const next = assetIdentity(newName);
      if (next.type !== indexed.type || next.json !== indexed.json) throw new Error("Keep the original resource file extension when renaming an asset.");
    }
    const settings = project.settings;
    const scopes: Record<string, string | null> = {};
    for (const [file, scope] of Object.entries(settings.resourceScopes ?? {})) {
      const next = mapPath(file);
      if (next) scopes[next] = mapModule(scope ?? undefined) ?? null;
    }
    const remapPaths = (paths?: string[]) => paths?.map(mapPath).filter((file): file is string => !!file);
    const nextSettings: ProjectSettings = { ...settings, resourceScopes: scopes,
      ignoredResourcePaths: remapPaths(settings.ignoredResourcePaths), buildOutputs: remapPaths(settings.buildOutputs),
      lastModule: mapModule(settings.lastModule) };
    // Keep generated build files excluded if their directory is renamed.
    if (relative === "build" && destination) nextSettings.ignoredResourcePaths = [...(nextSettings.ignoredResourcePaths ?? []), destination];
    const proposed = new ProjectSession(project.target, nextSettings);
    proposed.moduleNames = new Set([...project.moduleNames].map(mapModule).filter(Boolean));
    const identities = new Set<string>();
    for (const asset of project.resourceFiles.values()) {
      const file = mapPath(asset.file);
      if (!file) continue;
      const scope = mapModule(asset.module);
      // A filename or folder rename must preserve the resource's existing ownership.
      if (resourceScope(proposed, file) !== scope) scopes[file] = scope ?? null;
      const identity = assetIdentity(file.split("/").pop());
      const key = `${scope ?? ""}:${identity.type}:${identity.resref}`;
      if (identities.has(key)) throw new Error(`The operation would create a duplicate resource ${identity.resref}.${identity.ext}.`);
      identities.add(key);
    }
    if (!Object.keys(scopes).length && !settings.resourceScopes) delete nextSettings.resourceScopes;
    if (!nextSettings.lastModule || !proposed.moduleNames.has(nextSettings.lastModule)) {
      nextSettings.lastModule = [...proposed.moduleNames][0];
    }
    const moduleDocument = module && renamedModule ? await readModuleDocument(project, module) : undefined;
    let moved = false;
    try {
      if (destination) {
        await renameProjectEntry(project.target, relative, newName);
        moved = true;
        if (moduleDocument) await writeJson(project.target, destination, { ...moduleDocument, name: renamedModule });
        await refreshResourceIndex(proposed);
      }
      await writeJson(project.target, PROJECT_FILE, nextSettings);
      if (!destination) await deleteProjectEntry(project.target, relative);
    } catch (error) {
      if (moved) {
        if (moduleDocument) await writeJson(project.target, destination, moduleDocument);
        await renameProjectEntry(project.target, destination, basename);
      }
      await writeJson(project.target, PROJECT_FILE, settings);
      throw error;
    }
    project.settings = nextSettings;
    const state = useForgeStore.getState();
    const open = state.openModule?.name;
    const affected = [...project.resourceFiles.values()].filter(asset => withinPath(asset.file, relative));
    const selected = state.selection;
    const data = selected?.data as { projectResourcePath?: string; projectFile?: boolean; path?: string } | undefined;
    const selectedPath = data?.projectResourcePath ?? (data?.projectFile ? data.path : undefined);
    const affectedSelection = selectedPath && withinPath(selectedPath, relative) || affected.some(asset =>
      selected?.id === `${asset.module ? "module" : "project"}-asset:${asset.resref}.${asset.ext}` ||
      (asset.module && selected?.id === `module-dlg:${asset.resref}`));
    if (affectedSelection) state.clearSelection();
    try {
      await reloadProjectAssets(project);
      if (open && !state.moduleData?.memoryScene && (module === open || affected.some(asset => !asset.module || asset.module === open))) {
        const next = mapModule(open) ?? nextSettings.lastModule;
        if (next) await selectModule(next);
        else state.setOpenModule(null);
      }
    } finally { refreshProject(); }
  });
}

export async function chooseProject() {
  // Request the directory before any awaits so browser user activation survives.
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Open or Create Forge Project" });
  if (!directory?.path && !directory?.handle) return;
  return openProjectDirectory(directory);
}

export async function openProjectDirectory(directory: { path?: string; handle?: FileSystemHandle }, requireExisting = false) {
  return busy(async () => {
    if (ProjectSession.current) await pendingGlobalWrites.get(ProjectSession.current);
    if (ProjectSession.current && !(await prepareSceneSwitch())) return;
    const target = directory.handle
      ? { type: "browser" as const, handle: directory.handle as FileSystemDirectoryHandle }
      : { type: "electron" as const, path: directory.path };
    const existing = (await listProjectDirectory(target)).some(entry => entry.name === PROJECT_FILE && !entry.directory);
    if (requireExisting && !existing) throw new Error("This folder no longer contains a Forge project.");
    const game = useForgeStore.getState().gameKey;
    const name = directory.handle?.name ?? directory.path.split(/[\\/]/).filter(Boolean).pop() ?? "Forge Project";
    const settings: ProjectSettings = existing
      ? await readJson(target, PROJECT_FILE)
      : { version: 1, name, game };
    if (settings.version !== 1 || settings.game !== game || typeof settings.name !== "string") {
      throw new Error("This project uses a different game or an unsupported project format.");
    }
    const project = new ProjectSession(target, settings);
    await loadGlobalAssets(project);
    let modules = await listProjectModules(project);
    if (!modules.length) {
      await createModuleFile(project, "untitled");
      modules = ["untitled"];
    }
    const selected = modules.includes(settings.lastModule) ? settings.lastModule : modules[0];
    await readProjectModule(project, selected);
    settings.lastModule = selected;
    await writeJson(target, PROJECT_FILE, settings);
    ProjectSession.current = project;
    const cache = KotOR.ResourceLoader.CacheScopes[CacheScope.PROJECT];
    cache.forEach(resources => resources.clear());
    for (const asset of project.globalAssets.values()) cache.get(asset.type)?.set(asset.resref, asset.buffer);
    KotOR.MDLLoader.loader.reset();
    ModuleSession.clear();
    useForgeStore.getState().setProjectInfo(directory.path ?? name, settings.name);
    await selectModule(selected);
    refreshProject();
    if (target.type === "electron" && window.electron?.rememberForgeProject) {
      try {
        await window.electron.rememberForgeProject(target.path);
      } catch (error) {
        showToast(error, { kind: "error" });
      }
    }
  });
}

export async function saveProjectScene(format?: BuildFormat) {
  return busy(() => saveActiveModule(format));
}

export async function buildProject(format?: BuildFormat, all = false) {
  return busy(async () => {
    const project = requireProject();
    await syncProjectSettings(project);
    const session = ModuleSession.current;
    const memory = session?.data.memoryScene;
    if (!all && !session?.payload.projectModule && !memory) throw new Error("Wait for the module to load.");
    if (!memory && session?.dirty) await saveActiveModule(format);
    else if (!memory && format) {
      const name = session.data.name;
      const document = await readModuleDocument(project, name);
      await writeJson(project.target, `modules/${name}.json`, { ...document, format });
    }
    await loadGlobalAssets(project);
    try {
      const source = !all && memory
        ? { format: format ?? session.payload.format as BuildFormat, resources: await collectResources(session) }
        : undefined;
      return await buildProjectFiles(project, {
        compile: compileNssSource,
        readGame: async (resref, type) => {
          const override = KotOR.ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(type)?.get(resref);
          if (override) return override;
          const key = KotOR.KEYManager.Key?.getFileKey(resref, type);
          return key ? KotOR.KEYManager.Key.getFileBuffer(key) : undefined;
        },
      }, { selected: all ? undefined : session?.data.name, source });
    } finally {
      refreshProject();
    }
  });
}

export async function openProjectModule(name: string) {
  return busy(async () => {
    if (useForgeStore.getState().openModule?.path === `modules/${name}.json`) return;
    if (!(await prepareSceneSwitch())) return;
    await syncProjectSettings(requireProject());
    await loadGlobalAssets(requireProject());
    const cache = KotOR.ResourceLoader.CacheScopes[CacheScope.PROJECT];
    cache.forEach(resources => resources.clear());
    for (const asset of requireProject().globalAssets.values()) cache.get(asset.type)?.set(asset.resref, asset.buffer);
    KotOR.MDLLoader.loader.reset();
    await selectModule(name);
  });
}

export async function newProjectModule(name: string) {
  name = name.trim().toLowerCase();
  return busy(async () => {
    const project = requireProject();
    if (!validResref(name)) throw new Error("Use 1–16 letters, numbers or underscores for the module ResRef.");
    if ((await listProjectModules(project)).includes(name)) throw new Error("A module already uses that name.");
    if (!(await prepareSceneSwitch())) return;
    await createModuleFile(project, name);
    await selectModule(name);
    refreshProject();
  });
}

export async function importProjectModule(info: OpenModuleInfo, readArchive = (file: string) => KotOR.GameFileSystem.readFile(file)) {
  return busy(async () => {
    const project = requireProject();
    if (!(await prepareSceneSwitch())) return;
    if (info.container === "mod" || info.container === "rim") {
      const name = info.name.toLowerCase();
      if (!validResref(name)) throw new Error("Invalid module ResRef.");
      const state = useForgeStore.getState();
      state.setOpenModule({ ...info, name, readArchive });
      state.setSelection({ kind: "module", id: `module:${name}`, label: name });
      return;
    }
    const RT = KotOR.ResourceTypes;
    const folder = info.container === "folder" ? await readSceneFolder(info.path, info.directoryHandle) : undefined;
    const name = (folder?.name && validResref(folder.name) ? folder.name : folder?.area ?? info.name).toLowerCase();
    if (!validResref(name)) throw new Error("Invalid imported module ResRef.");
    if ((await listProjectModules(project)).includes(name)) {
      await selectModule(name);
      return;
    }

    const archives = folder?.archives ?? [];
    const dialogueArchive = folder?.dialogueArchive;
    const resources = new Map<string, ModuleResource>();
    for (const [index, archive] of archives.entries()) {
      const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
      for (const entry of entries) {
        const resref = entry.resRef.toLowerCase();
        const type = entry.resType;
        const key = resourceKey(resref, type);
        if (resources.has(key)) continue;
        const part = archive === dialogueArchive ? "dialogue" : archive instanceof KotOR.RIMObject
          ? (index === 0 ? "main" : "companion") : isMainResource(type) ? "main" : "companion";
        resources.set(key, { resref, type, part, buffer: await archive.getResourceBufferByResRef(resref, type) });
      }
    }
    const ifo = resources.get(resourceKey("module", RT.ifo));
    const area = ifo && String(new KotOR.GFFObject(ifo.buffer).RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue() ?? "").toLowerCase();
    if (area) {
      for (const type of [RT.lyt, RT.vis]) {
        const key = resourceKey(area, type);
        if (resources.has(key)) continue;
        const buffer = await KotOR.ResourceLoader.loadResource(type, area).catch((): undefined => undefined);
        if (buffer?.length) resources.set(key, { resref: area, type, buffer, part: "main" });
      }
    }
    await writeProjectModule(project, name, [...resources.values()], "mod");
    await selectModule(name);
    refreshProject();
  });
}

async function requireProjectFolder(project: ProjectSession, folder: string) {
  if (!folder) return;
  const parts = folder.split("/");
  const name = parts.pop();
  if (!(await listProjectDirectory(project.target, parts.join("/"))).some(entry => entry.directory && entry.name === name)) {
    throw new Error("The destination folder no longer exists.");
  }
}

export async function createProjectFolder(parent: string, name: string) {
  return busy(async () => {
    const project = requireProject();
    validateProjectEntryName(name);
    await requireProjectFolder(project, parent);
    if ((await listProjectDirectory(project.target, parent)).some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`An entry named ${name} already exists.`);
    }
    await ensureProjectDirectory(project.target, parent ? `${parent}/${name}` : name);
    refreshProject();
  });
}

async function assetDestination(project: ProjectSession, asset: ModuleResource, module: string | undefined, folder: string) {
  await requireProjectFolder(project, folder);
  const name = projectResourceFilename(asset);
  const file = folder ? `${folder}/${name}` : name;
  if (ignoredResourcePath(project, file) || resourceScope(project, file) !== module) {
    throw new Error("This folder is outside the selected project resource scope.");
  }
  if ((await listProjectDirectory(project.target, folder)).some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`An entry named ${name} already exists.`);
  }
  return folder;
}

export async function saveGlobalAsset(resref: string, type: number, buffer: Uint8Array, folder?: string) {
  const project = requireProject();
  if (!validNativeResref(resref)) throw new Error("Invalid global asset ResRef.");
  resref = resref.toLowerCase();
  const key = resourceKey(resref, type);
  const previous = pendingGlobalWrites.get(project);
  const write = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
    await syncProjectSettings(project);
    await refreshResourceIndex(project);
    const old = findResourceFile(project, resref, type);
    const asset: ModuleResource = { resref, type, buffer, part: "companion" };
    if (folder !== undefined && old) throw new Error("A resource already uses that name and type.");
    const directory = folder !== undefined ? await assetDestination(project, asset, undefined, folder)
      : old ? old.file.split("/").slice(0, -1).join("/") : defaultResourceDirectory(project, type);
    const file = await writeAsset(project.target, directory, asset, old?.file.split("/").pop());
    if (old && old.file !== file) await removeProjectFile(project.target, old.file);
    await refreshResourceIndex(project);
    project.globalAssets.set(key, { ...asset, file });
    if (ProjectSession.current === project) {
      KotOR.ResourceLoader.CacheScopes[CacheScope.PROJECT].get(type)?.set(resref, buffer);
      if ([KotOR.ResourceTypes.mdl, KotOR.ResourceTypes.mdx].includes(type)) KotOR.MDLLoader.loader.reset();
      refreshProject();
    }
  });
  pendingGlobalWrites.set(project, write);
  await write;
}

/** Store a reusable asset on disk without instantiating it in the scene. */
export async function saveProjectAsset(resref: string, type: number, buffer: Uint8Array, module?: string, folder?: string) {
  if (!module) return saveGlobalAsset(resref, type, buffer, folder);
  const project = requireProject();
  if (!validNativeResref(resref)) throw new Error("Invalid asset ResRef.");
  resref = resref.toLowerCase();
  const previous = pendingGlobalWrites.get(project);
  const write = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
    await syncProjectSettings(project);
    await refreshResourceIndex(project);
    if (!project.moduleNames.has(module)) throw new Error("The destination module no longer exists.");
    const key = resourceKey(resref, type);
    const old = findResourceFile(project, resref, type, module);
    const asset: ModuleResource = { resref, type, buffer, part: "companion" };
    if (folder !== undefined && old) throw new Error("A resource already uses that name and type.");
    const directory = folder !== undefined ? await assetDestination(project, asset, module, folder)
      : old ? old.file.split("/").slice(0, -1).join("/") : defaultResourceDirectory(project, type, module);
    const file = await writeAsset(project.target, directory, asset, old?.file.split("/").pop());
    if (old && old.file !== file) await removeProjectFile(project.target, old.file);
    await refreshResourceIndex(project);
    if (ProjectSession.current === project) {
      const session = ModuleSession.current;
      if (session?.data.name === module) {
        session.importedResources.set(key, asset);
        session.editedResources.delete(key);
        session.retiredResources.delete(key);
        const baseline: ModuleResource[] = session.payload.projectResources ?? [];
        session.payload.projectResources = [...baseline.filter(resource => resourceKey(resource.resref, resource.type) !== key), asset];
        KotOR.ResourceLoader.CacheScopes[CacheScope.MODULE].get(type)?.set(resref, buffer);
        useForgeStore.getState().setModuleData({ ...session.data });
      }
      refreshProject();
    }
  });
  pendingGlobalWrites.set(project, write);
  try { await write; }
  finally { if (pendingGlobalWrites.get(project) === write) pendingGlobalWrites.delete(project); }
}

/** Persist inspector text edits in the selected project, in invocation order. */
export async function saveProjectTextFile(project: ProjectSession, relative: string, buffer: Uint8Array) {
  const previous = pendingGlobalWrites.get(project);
  const write = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
    await writeProjectFile(project.target, relative, buffer);
    if (relative === PROJECT_FILE && project === ProjectSession.current) {
      // Raw text is always saved. Keep the active settings usable while a JSON edit is incomplete.
      try { await syncProjectSettings(project); } catch { /* validated on the next project operation */ }
      return;
    }
    const file = relative.split("/").pop();
    if (!file || project !== ProjectSession.current) return;
    let identity: ReturnType<typeof assetIdentity>;
    try { identity = assetIdentity(file); } catch { return; }
    const indexed = project.resourceFiles.get(relative);
    // New module-tree scripts are written using the configured source folder.
    if (!indexed) await refreshResourceIndex(project);
    const resource = project.resourceFiles.get(relative);
    if (!resource) return;
    const scope = resource.module;
    const { resref, type, json } = identity;
    const key = resourceKey(resref, type);
    if (!scope) {
      // A raw JSON document can be temporarily incomplete while it is being edited.
      // Keep the last usable engine resource until the next valid save or refresh.
      let asset: ModuleResource;
      try { asset = await readAsset(project.target, relative); }
      catch (error) { if (json) return; throw error; }
      project.globalAssets.set(key, { ...asset, file: relative });
      KotOR.ResourceLoader.CacheScopes[CacheScope.PROJECT].get(type)?.set(resref, asset.buffer);
    } else if (!json) {
      const session = ModuleSession.current;
      if (session?.payload.projectModule && session.data.name === scope) {
        const asset = { resref, type, buffer, part: "companion" as const };
        session.importedResources.set(key, asset);
        session.retiredResources.delete(key);
        const baseline: ModuleResource[] = session.payload.projectResources ?? [];
        session.payload.projectResources = [...baseline.filter(resource => resourceKey(resource.resref, resource.type) !== key), asset];
        if (!baseline.some(resource => resourceKey(resource.resref, resource.type) === key)) refreshProject();
        KotOR.ResourceLoader.CacheScopes[CacheScope.MODULE].get(type)?.set(resref, buffer);
      }
    }
  });
  pendingGlobalWrites.set(project, write);
  try { await write; }
  finally {
    if (pendingGlobalWrites.get(project) === write) pendingGlobalWrites.delete(project);
  }
}

export async function readIndexedProjectAsset(resref: string, type: number, module?: string) {
  const project = requireProject();
  await pendingGlobalWrites.get(project);
  const source = findResourceFile(project, resref, type, module) ?? (module ? findResourceFile(project, resref, type) : undefined);
  if (!source) throw new Error(`Project resource ${resref} was not found.`);
  return (await readAsset(project.target, source.file)).buffer;
}

export function readGlobalAsset(resref: string, type: number) {
  const asset = requireProject().globalAssets.get(resourceKey(resref, type));
  if (!asset) throw new Error("The project asset is no longer available.");
  return asset.buffer;
}

export async function importGlobalAssets(files: readonly File[], module?: string) {
  return busy(async () => {
    const project = requireProject();
    const prepared = await Promise.all(files.map(async file => {
      const match = /^([a-z0-9_]{1,16})\.([a-z0-9]+)$/i.exec(file.name);
      const type = match && KotOR.ResourceTypes[match[2].toLowerCase()];
      if (!match || typeof type !== "number" || ["ifo", "are", "git", "mod", "rim", "erf", "sav", "bif", "key", "json"].includes(match[2].toLowerCase())) {
        throw new Error(`Unsupported global asset "${file.name}".`);
      }
      return { resref: match[1].toLowerCase(), type, buffer: new Uint8Array(await file.arrayBuffer()) };
    }));
    await refreshResourceIndex(project);
    const seen = new Set([...project.resourceFiles.values()].filter(asset => asset.module === module).map(asset => resourceKey(asset.resref, asset.type)));
    for (const asset of prepared) {
      const key = resourceKey(asset.resref, asset.type);
      if (seen.has(key)) throw new Error(`A resource already uses ${asset.resref}.`);
      seen.add(key);
    }
    for (const asset of prepared) await saveProjectAsset(asset.resref, asset.type, asset.buffer, module);
  });
}

/** Publish a Blender batch without changing resource identities or saving unrelated scene edits. */
export async function writeBlenderRoomBatch(project: ProjectSession, session: ModuleSession, rooms: {
  name: string;
  assets: Map<number, Uint8Array>;
  blend: Uint8Array;
}[]) {
  return busy(async () => {
    if (ProjectSession.current !== project || ModuleSession.current !== session) throw new Error("The active module changed.");
    await syncProjectSettings(project);
    await refreshResourceIndex(project);
    const module = session.data.name;
    const changes = new Map<string, Uint8Array>();
    for (const room of rooms) {
      const folder = `${defaultResourceDirectory(project, KotOR.ResourceTypes.mdl, module)}/${room.name}`;
      if (resourceScope(project, `${folder}/${room.name}.mdl`) !== module || ignoredResourcePath(project, folder)) {
        throw new Error(`The project settings do not allow a model folder for ${room.name}.`);
      }
      changes.set(`${folder}/${room.name}.blend`, room.blend);
      for (const [type, bytes] of room.assets) {
        const shared = findResourceFile(project, room.name, type);
        if (shared) throw new Error(`The shared asset ${shared.file} would override this module's geometry in-game. Give the module room its own model name before exporting.`);
        const previous = findResourceFile(project, room.name, type, module);
        const filename = previous?.file ?? `${folder}/${room.name}.${KotOR.ResourceTypes.getKeyByValue(type)}`;
        changes.set(filename, bytes);
      }
    }
    const backups = new Map<string, Uint8Array | undefined>();
    for (const file of changes.keys()) {
      backups.set(file, await readProjectFile(project.target, file).catch((error): undefined => {
        if (error?.code === "ENOENT" || /ENOENT/.test(String(error))) return undefined;
        throw error;
      }));
    }
    const written: string[] = [];
    try {
      for (const [file, bytes] of changes) {
        await writeProjectFile(project.target, file, bytes);
        written.push(file);
      }
      await refreshResourceIndex(project);
    } catch (error) {
      for (const file of written.reverse()) {
        const original = backups.get(file);
        if (original) await writeProjectFile(project.target, file, original);
        else await removeProjectFile(project.target, file);
      }
      throw error;
    }
    for (const room of rooms) {
      for (const [type, buffer] of room.assets) {
        const key = resourceKey(room.name, type);
        const asset: ModuleResource = { resref: room.name, type, buffer, part: "companion" };
        session.importedResources.set(key, asset);
        session.retiredResources.delete(key);
        const baseline: ModuleResource[] = session.payload.projectResources ?? [];
        session.payload.projectResources = [...baseline.filter(resource => resourceKey(resource.resref, resource.type) !== key), asset];
        KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, room.name, buffer);
      }
    }
    KotOR.MDLLoader.loader.reset();
    refreshProject();
  });
}
