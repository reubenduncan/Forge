import { ProjectSession, findResourceFile, readAsset } from "@/apps/forge/project/projectData";
import * as KotOR from "@/apps/forge/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";

const extensions = ["mdl", "mdx", "wok"] as const;
export type RoomAsset = typeof extensions[number];

export async function overrideDirectory() {
  const dirs = await KotOR.GameFileSystem.readdir("", { list_dirs: true });
  return dirs.map(directory => directory.split(/[\\/]/).pop()).find(directory => directory.toLowerCase() === "override");
}

export async function findOverrideRoomAssets() {
  const directory = await overrideDirectory();
  const assets = new Map<string, Partial<Record<RoomAsset, string>>>();
  if (!directory) return assets;
  for (const entry of await KotOR.GameFileSystem.readdir(directory)) {
    const filename = entry.split(/[\\/]/).pop();
    const match = /^([a-z0-9_]{1,16})\.(mdl|mdx|wok)$/i.exec(filename);
    if (!match) continue;
    const resref = match[1].toLowerCase();
    const extension = match[2].toLowerCase() as RoomAsset;
    const asset = assets.get(resref) ?? {};
    asset[extension] = `${directory}/${filename}`;
    assets.set(resref, asset);
  }
  return assets;
}

export async function loadOverrideRoom(resref: string, index?: Awaited<ReturnType<typeof findOverrideRoomAssets>>, module?: string) {
  const found = (index ?? await findOverrideRoomAssets()).get(resref);
  const assets = new Map<number, Uint8Array>();
  const project = ProjectSession.current;
  for (const extension of extensions) {
    const type = KotOR.ResourceTypes[extension];
    const local = project && module && findResourceFile(project, resref, type, module);
    if (local) {
      assets.set(type, (await readAsset(project.target, local.file)).buffer);
      continue;
    }
    const shared = project?.globalAssets.get(`${type}:${resref.toLowerCase()}`);
    if (shared) {
      assets.set(type, shared.buffer);
      continue;
    }
    if (!found?.[extension]) continue;
    const bytes = await KotOR.GameFileSystem.readFile(found[extension]);
    assets.set(type, bytes);
    KotOR.ResourceLoader.setCache(CacheScope.OVERRIDE, type, resref, bytes);
  }
  if (assets.has(KotOR.ResourceTypes.mdl) || assets.has(KotOR.ResourceTypes.mdx)) {
    KotOR.MDLLoader.loader.reset();
  }
  return assets;
}

export async function stockRoomOrigin(resref: string) {
  const rt = KotOR.ResourceTypes;
  const keys = KotOR.KEYManager.Key?.keys ?? [];
  const candidates = keys.filter(key => key.resType === rt.lyt &&
    resref.startsWith(key.resRef.toLowerCase())).sort((a, b) => b.resRef.length - a.resRef.length);
  for (const { resRef } of candidates) {
    const bytes = await KotOR.ResourceLoader.loadResource(rt.lyt, resRef.toLowerCase()).catch((): undefined => undefined);
    if (!bytes?.length) continue;
    const entry = new KotOR.LYTObject(bytes).rooms.find(room => room.name.toLowerCase() === resref);
    if (entry) return entry.position;
  }
  return undefined;
}
