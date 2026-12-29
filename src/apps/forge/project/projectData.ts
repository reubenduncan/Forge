import { readWalkmeshHeader } from "@/odyssey/readWalkmeshHeader";
import { Vector3, Quaternion } from "three";
import { ResourceTypes, GFFObject, LYTObject, BinaryReader, KEYManager } from "@/KotOR";
import type { ExportTarget } from "@/apps/forge/helpers/exportDisk";
import { nativeResrefPattern, resourceKey, validNativeResref, type ModuleResource } from "@/apps/forge/module/moduleResource";
import { createSceneArchives, type ResourcePart } from "@/apps/forge/module/sceneFolder";
import { readJson, readProjectFile, writeJson, writeProjectFile, listProjectDirectory, removeProjectFile } from "./projectDisk";
import { toProjectGff, fromProjectGff, isBinaryGff, type JsonGff } from "./gffJson";

export const PROJECT_FILE = "forge-project.json";
export type BuildFormat = "mod" | "rim";
export interface ProjectSettings {
  version: 1;
  name: string;
  game: "kotor" | "tsl";
  lastModule?: string;
  buildOutputs?: string[];
  resourceScopes?: Record<string, string | null>;
  ignoredResourcePaths?: string[];
  moduleAssetLayout?: "type";
}
export interface ProjectModule {
  version: 1;
  name: string;
  format: BuildFormat;
  ifo: { resref: string; gff: JsonGff };
  are: { resref: string; gff: JsonGff };
  git: { resref: string; gff: JsonGff };
  layout?: {
    resref: string;
    filedependancy: string;
    rooms: { name: string; position: { x: number; y: number; z: number } }[];
    tracks: { name: string; position: { x: number; y: number; z: number } }[];
    obstacles: { name: string; position: { x: number; y: number; z: number } }[];
    doorhooks: { room: string; name: string; position: { x: number; y: number; z: number }; quaternion: { x: number; y: number; z: number; w: number } }[];
  };
}
export interface ProjectAsset extends ModuleResource {
  /** Project-relative source path. */
  file: string;
}

export class ProjectSession {
  static current: ProjectSession | undefined;
  globalAssets = new Map<string, ProjectAsset>();
  resourceFiles = new Map<string, IndexedResource>();
  moduleNames = new Set<string>();
  constructor(readonly target: ExportTarget, public settings: ProjectSettings) {}
}

export const validResref = (name: string) => /^[a-z0-9_]{1,16}$/i.test(name);
export function assetIdentity(file: string) {
  const match = new RegExp(`^(${nativeResrefPattern})\\.([a-z0-9]+)(\\.json)?$`, "i").exec(file);
  if (!match) throw new Error(`Invalid project asset filename "${file}".`);
  const resref = match[1].toLowerCase();
  const ext = match[2].toLowerCase();
  const type = ResourceTypes[ext];
  if (typeof type !== "number" || ["rim", "mod", "erf", "sav", "bif", "key", "json"].includes(ext)) {
    throw new Error(`Unsupported project asset "${file}".`);
  }
  return { resref, ext, type, json: !!match[3] };
}

export function projectResourcePart(type: number): ResourcePart {
  const { ifo, are, git } = ResourceTypes;
  return [ifo, are, git].includes(type) ? "main" : "companion";
}

export interface IndexedResource {
  file: string;
  resref: string;
  type: number;
  ext: string;
  json: boolean;
  module?: string;
}

const resourceFolders: Record<string, string> = {
  utc: "characters", utp: "placeables", utd: "doors", uti: "items", utt: "triggers",
  ute: "encounters", utw: "waypoints", uts: "sounds", utm: "stores",
  nss: "scripts", ncs: "scripts", dlg: "dialogue", jrl: "journal", "2da": "tables",
  mdl: "models", mdx: "models", wok: "walkmeshes", pwk: "walkmeshes", dwk: "walkmeshes",
  lyt: "layouts", vis: "layouts", pth: "layouts", tga: "textures", tpc: "textures",
  txi: "textures", dds: "textures", wav: "sounds", bmu: "sounds", tlk: "strings",
};

export function resourceFolder(type: number) {
  const ext = ResourceTypes.getKeyByValue(type);
  return resourceFolders[ext] ?? "resources";
}

export function defaultResourceDirectory(project: ProjectSession, type: number, module?: string) {
  const folder = resourceFolder(type);
  const conventional = module
    ? (project.settings.moduleAssetLayout === "type" ? `${folder}/${module}` : `modules/${module}/${folder}`)
    : folder;
  // When creating a module its document is written after its first assets.
  if (module && !project.moduleNames.has(module)) return conventional;
  const fallback = module ? `modules/${module}/${folder}` : `shared/${folder}`;
  for (const directory of [conventional, fallback]) {
    if (resourceScope(project, `${directory}/resource`) === module) return directory;
  }
  throw new Error(`The configured resource scopes do not allow a default folder for ${module ?? "shared"} ${folder}.`);
}

export function resourceScope(project: ProjectSession, file: string): string | undefined {
  const explicit = Object.entries(project.settings.resourceScopes ?? {})
    .filter(([prefix]) => file === prefix || file.startsWith(prefix + "/"))
    .sort(([a], [b]) => b.length - a.length)[0];
  if (explicit) return explicit[1]?.toLowerCase();
  const [first, second, ...rest] = file.split("/");
  if (!rest.length) return undefined;
  const module = second.toLowerCase();
  const folder = first.toLowerCase();
  if (folder === "modules" && project.moduleNames.has(module)) return module;
  if (project.settings.moduleAssetLayout === "type" &&
      (Object.values(resourceFolders).includes(folder) || folder === "resources") && project.moduleNames.has(module)) return module;
  return undefined;
}

export function ignoredResourcePath(project: ProjectSession, file: string) {
  return file === ".forge-cli.lock" || file.startsWith(".forge-cli-stage-") || ["build", ".git", ...(project.settings.moduleAssetLayout === "type" ? ["models/blender"] : []), ...(project.settings.ignoredResourcePaths ?? [])].some(prefix =>
    file === prefix || file.startsWith(prefix + "/")) ||
    /^modules\/[^/]+\/blender(?:\/|$)/.test(file);
}

export async function refreshResourceIndex(project: ProjectSession) {
  project.moduleNames = new Set(await listProjectModules(project));
  const files = new Map<string, IndexedResource>();
  const identities = new Map<string, IndexedResource>();
  const scan = async (directory: string) => {
    for (const entry of await listProjectDirectory(project.target, directory)) {
      const file = directory ? `${directory}/${entry.name}` : entry.name;
      if (ignoredResourcePath(project, file)) continue;
      if (entry.directory) { await scan(file); continue; }
      let identity: ReturnType<typeof assetIdentity>;
      try { identity = assetIdentity(entry.name); } catch { continue; }
      const module = resourceScope(project, file);
      if (module && !project.moduleNames.has(module)) throw new Error(`Unknown module scope "${module}" for ${file}.`);
      // The module document supplies its own IFO/ARE/GIT and layout.
      if (!module && [ResourceTypes.ifo, ResourceTypes.are, ResourceTypes.git].includes(identity.type)) continue;
      const asset = { file, ...identity, module };
      const key = `${module ?? ""}:${identity.type}:${identity.resref}`;
      const duplicate = identities.get(key);
      if (duplicate) throw new Error(`Duplicate resource ${identity.resref}.${identity.ext}: ${duplicate.file} and ${file}.`);
      identities.set(key, asset);
      files.set(file, asset);
    }
  };
  await scan("");
  project.resourceFiles = files;
}

export async function loadGlobalAssets(project: ProjectSession) {
  await refreshResourceIndex(project);
  const assets = new Map<string, ProjectAsset>();
  for (const entry of project.resourceFiles.values()) {
    if (entry.module) continue;
    const resource = await readAsset(project.target, entry.file);
    assets.set(resourceKey(resource.resref, resource.type), { ...resource, file: entry.file });
  }
  project.globalAssets = assets;
}

export function findResourceFile(project: ProjectSession, resref: string, type: number, module?: string) {
  return [...project.resourceFiles.values()].find(asset =>
    asset.module === module && asset.resref === resref.toLowerCase() && asset.type === type);
}

function listModuleAssetFiles(project: ProjectSession, name: string) {
  return [...project.resourceFiles.values()].filter(asset => asset.module === name).sort((a, b) => a.file.localeCompare(b.file));
}

export function projectResourceFilename(resource: ModuleResource) {
  const ext = ResourceTypes.getKeyByValue(resource.type);
  if (!ext) throw new Error(`Unsupported KotOR resource type ${resource.type} for "${resource.resref}".`);
  if (!validNativeResref(resource.resref)) throw new Error(`Invalid KotOR resource name "${resource.resref}.${ext}".`);
  return `${resource.resref.toLowerCase()}.${ext}${isBinaryGff(resource.buffer) ? ".json" : ""}`;
}

export async function readAsset(target: ExportTarget, relative: string, part?: ResourcePart): Promise<ModuleResource> {
  const { resref, type, json } = assetIdentity(relative.split("/").pop());
  const buffer = json
    ? fromProjectGff(await readJson<JsonGff>(target, relative)).getExportBuffer()
    : await readProjectFile(target, relative);
  return { resref, type, buffer, part: part ?? projectResourcePart(type) };
}

export async function writeAsset(target: ExportTarget, directory: string, resource: ModuleResource, existingName?: string) {
  const canonical = projectResourceFilename(resource);
  const file = existingName?.toLowerCase() === canonical.toLowerCase() ? existingName : canonical;
  if (file.toLowerCase().endsWith(".json")) {
    await writeJson(target, directory ? `${directory}/${file}` : file, toProjectGff(new GFFObject(resource.buffer)));
  } else {
    await writeProjectFile(target, directory ? `${directory}/${file}` : file, resource.buffer);
  }
  return directory ? `${directory}/${file}` : file;
}

export async function listProjectModules(project: ProjectSession) {
  return (await listProjectDirectory(project.target, "modules"))
    .filter(entry => !entry.directory && /\.json$/i.test(entry.name) && validResref(entry.name.slice(0, -5)))
    .map(entry => entry.name.slice(0, -5).toLowerCase()).sort();
}

export async function writeProjectModule(project: ProjectSession, name: string, resources: ModuleResource[], format: BuildFormat, retired: ReadonlySet<string> = new Set()) {
  if (!validResref(name)) throw new Error("Module names must be KotOR ResRefs.");
  const RT = ResourceTypes;
  const root = (type: number) => {
    const asset = resources.find(resource => resource.type === type && (type !== RT.ifo || resource.resref === "module"));
    if (!asset) throw new Error(`Missing module ${ResourceTypes.getKeyByValue(type)}.`);
    return { resref: asset.resref, gff: toProjectGff(new GFFObject(asset.buffer)) };
  };
  const ifo = root(RT.ifo);
  const entryArea = String(fromProjectGff(ifo.gff).RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue() ?? "").toLowerCase();
  const areaRoot = (type: number) => {
    const asset = resources.find(resource => resource.type === type && resource.resref.toLowerCase() === entryArea);
    if (!asset) throw new Error(`Missing entry area ${entryArea}.`);
    return { resref: asset.resref, gff: toProjectGff(new GFFObject(asset.buffer)) };
  };
  const are = areaRoot(RT.are);
  const git = areaRoot(RT.git);
  await refreshResourceIndex(project);
  const layoutResource = resources.find(resource => resource.type === RT.lyt && resource.resref === are.resref);
  const lyt = layoutResource && new LYTObject(layoutResource.buffer);
  const layout: ProjectModule["layout"] = lyt && {
    resref: layoutResource.resref, filedependancy: lyt.filedependancy,
    rooms: lyt.rooms, tracks: lyt.tracks, obstacles: lyt.obstacles,
    doorhooks: lyt.doorhooks.map(hook => ({ ...hook, quaternion: {
      x: hook.quaternion.x, y: hook.quaternion.y, z: hook.quaternion.z, w: hook.quaternion.w,
    } })),
  };
  const existing = await listModuleAssetFiles(project, name);
  const retained = new Map<string, string>();
  for (const resource of resources) {
    if (resource === layoutResource) continue;
    if ((resource.type === RT.ifo && resource.resref === ifo.resref) ||
        (resource.type === RT.are && resource.resref === are.resref) ||
        (resource.type === RT.git && resource.resref === git.resref)) continue;
    const key = `${resource.type}:${resource.resref.toLowerCase()}`;
    const old = existing.find(asset => asset.resref === resource.resref.toLowerCase() && asset.type === resource.type);
    const directory = old ? old.file.split("/").slice(0, -1).join("/") : defaultResourceDirectory(project, resource.type, name);
    retained.set(key, await writeAsset(project.target, directory, resource, old?.file.split("/").pop()));
  }
  const document: ProjectModule = { version: 1, name, format, ifo, are, git, layout };
  await writeJson(project.target, `modules/${name}.json`, document);
  for (const asset of existing) {
    const key = `${asset.type}:${asset.resref}`;
    if ((retired.has(key) && !retained.has(key)) ||
        (retained.has(key) && retained.get(key) !== asset.file)) {
      await removeProjectFile(project.target, asset.file);
    }
  }
  await refreshResourceIndex(project);
  return document;
}

export async function readModuleDocument(project: ProjectSession, name: string): Promise<ProjectModule> {
  if (!validResref(name)) throw new Error("Invalid module name.");
  const stored = await readJson<ProjectModule & { assets?: unknown }>(project.target, `modules/${name}.json`);
  const { assets: _legacyAssets, ...document } = stored;
  if (document.version !== 1 || document.name !== name || !["mod", "rim"].includes(document.format)) {
    throw new Error(`Invalid project module "${name}".`);
  }
  return document;
}

export type ReadGameResource = (resref: string, type: number) => Promise<Uint8Array | undefined>;

const readEditorGameResource: ReadGameResource = async (resref, type) => {
  const key = KEYManager.Key?.getFileKey(resref, type);
  return key ? KEYManager.Key.getFileBuffer(key) : undefined;
};

export async function readProjectModule(project: ProjectSession, name: string, forBuild = false,
  readStock: ReadGameResource = readEditorGameResource) {
  if (!forBuild) await refreshResourceIndex(project);
  const document = await readModuleDocument(project, name);
  const RT = ResourceTypes;
  const are = fromProjectGff(document.are.gff);
  const rooms = (are.RootNode.getFieldByLabel("Rooms")?.getChildStructs() ?? []).map(room =>
    String(room.getFieldByLabel("RoomName")?.getValue() ?? "").toLowerCase());
  const roomNames = new Set(rooms);
  if (rooms.some(room => !validResref(room)) || roomNames.size !== rooms.length) {
    throw new Error(`Invalid or duplicate ARE room name in ${name}.`);
  }
  const previousRooms = document.layout?.rooms ?? [];
  const previousIndices = new Map(previousRooms.map(room => [room.name.toLowerCase(), room]));
  const layoutRooms = [
    ...previousRooms.filter(room => roomNames.has(room.name.toLowerCase())),
    ...rooms.filter(room => !previousIndices.has(room)).map(name => ({ name, position: { x: 0, y: 0, z: 0 } })),
  ];
  const indices = new Map(layoutRooms.map((room, i) => [room.name.toLowerCase(), i]));
  const topologyChanged = previousRooms.length !== layoutRooms.length ||
    previousRooms.some((room, i) => room.name.toLowerCase() !== layoutRooms[i]?.name.toLowerCase());
  const remapWalkmesh = (resref: string, input: Uint8Array) => {
    const { fileType, version, edgesCount, offsetToEdges } = readWalkmeshHeader(new BinaryReader(input));
    if (fileType !== "BWM " || version !== "V1.0" || (edgesCount && offsetToEdges + edgesCount * 8 > input.length)) {
      throw new Error(`Invalid walkmesh edge table for ${resref}.`);
    }
    const buffer = input.slice();
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    let changed = false;
    for (let i = 0; i < edgesCount; i++) {
      const offset = offsetToEdges + i * 8 + 4;
      const previous = view.getInt32(offset, true);
      const destination = previousIndices.has(resref) ? previousRooms[previous]?.name.toLowerCase() : undefined;
      const next = indices.get(destination) ?? -1;
      if (next !== previous) {
        view.setInt32(offset, next, true);
        changed = true;
      }
    }
    return changed ? buffer : input;
  };
  const resources: ModuleResource[] = [];
  const sourceResources: ModuleResource[] = [];
  const keys = new Set<string>();
  const add = (resource: ModuleResource) => {
    const key = `${resource.type}:${resource.resref.toLowerCase()}`;
    if (!validNativeResref(resource.resref) || keys.has(key)) throw new Error(`Duplicate or invalid module resource "${resource.resref}".`);
    keys.add(key);
    resources.push(resource);
  };
  for (const kind of ["ifo", "are", "git"] as const) {
    const asset = document[kind];
    add({ resref: asset.resref, type: ResourceTypes[kind], buffer: fromProjectGff(asset.gff).getExportBuffer(), part: "main" });
  }
  {
    const source = document.layout;
    const layout = new LYTObject();
    const position = (value: { x: number; y: number; z: number }) => new Vector3(value.x, value.y, value.z);
    layout.filedependancy = source?.filedependancy ?? "";
    layout.rooms = layoutRooms.map(room => ({ ...room, position: position(room.position) }));
    layout.tracks = (source?.tracks ?? []).map(track => ({ ...track, position: position(track.position) }));
    layout.obstacles = (source?.obstacles ?? []).map(obstacle => ({ ...obstacle, position: position(obstacle.position) }));
    layout.doorhooks = (source?.doorhooks ?? []).filter(hook => roomNames.has(hook.room.toLowerCase())).map(hook => ({ ...hook, position: position(hook.position),
      quaternion: new Quaternion(hook.quaternion.x, hook.quaternion.y, hook.quaternion.z, hook.quaternion.w),
    }));
    add({ resref: document.are.resref, type: RT.lyt, buffer: layout.export(), part: "companion" });
  }
  const files = await listModuleAssetFiles(project, name);
  const geometryNames = new Set([...previousIndices.keys(), ...files.filter(file => file.type === RT.wok).map(file => file.resref)]);
  for (const asset of files) {
    const { resref, type } = asset;
    // The entry area resources are generated exclusively from the module document.
    if (keys.has(`${type}:${resref}`) && [RT.ifo, RT.are, RT.git, RT.lyt].includes(type)) continue;
    if (topologyChanged && type === RT.vis && resref === document.are.resref) continue;
    if (forBuild && [RT.mdl, RT.mdx, RT.wok].includes(type) &&
        geometryNames.has(resref) && !roomNames.has(resref)) continue;
    const resource = await readAsset(project.target, asset.file);
    sourceResources.push({ ...resource });
    if (topologyChanged && type === RT.wok && roomNames.has(resref)) {
      resource.buffer = remapWalkmesh(resref, resource.buffer);
    }
    add(resource);
  }
  if (topologyChanged) {
    // Stock rooms can resolve their walkmeshes from the game's KEY/BIF files.
    // A changed LYT index requires a module-local copy of any affected WOK.
    for (const resref of roomNames) {
      if (keys.has(`${RT.wok}:${resref}`) || project.globalAssets.has(`${RT.wok}:${resref}`)) continue;
      const original = await readStock(resref, RT.wok);
      if (!original?.length) continue;
      const buffer = remapWalkmesh(resref, original);
      if (buffer !== original) add({ resref, type: RT.wok, buffer, part: "companion" });
    }
    const visibility = layoutRooms.flatMap(room => [
      `${room.name} ${layoutRooms.length - 1}`,
      ...layoutRooms.filter(other => other !== room).map(other => `  ${other.name}`),
    ]);
    add({ resref: document.are.resref, type: RT.vis, part: "companion",
      buffer: new TextEncoder().encode(visibility.join("\n") + "\n") });
  }
  return { document, resources, sourceResources };
}

export async function loadProjectModule(name: string) {
  const project = ProjectSession.current;
  if (!project) throw new Error("Open a project first.");
  const { document, resources, sourceResources } = await readProjectModule(project, name);
  const groups = { main: [], companion: [], dialogue: [] } as Record<ResourcePart, ModuleResource[]>;
  for (const resource of resources) groups[resource.part].push(resource);
  return { ...await createSceneArchives(groups, name), format: document.format, projectDocument: document, projectResources: sourceResources };
}
