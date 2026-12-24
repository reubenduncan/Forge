import type { IndexedResource } from "@/apps/forge/project/projectData";
import { readGlobalAsset, readIndexedProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { readModuleAsset } from "@/apps/forge/module/moduleAssets";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import type { FsEntry } from "@/apps/forge/fs/fileTree";
import { getArchiveProvider } from "@/apps/forge/fs/archiveProvider";
import * as KotOR from "@/apps/forge/KotOR";
import { addSceneObject, type PlacementType } from "./sceneEditing";
import type { Vector3 } from "three";

export const SCENE_ASSET_MIME = "application/x-forge-scene-asset";

const kinds: Partial<Record<string, PlacementType>> = {
  utc: "creature", utd: "door", utp: "placeable", utt: "trigger", ute: "encounter",
  utw: "waypoint", uts: "sound", utm: "store", uti: "item", mdl: "room", mdx: "room", wok: "room",
};

type Asset = (FsEntry | ArchiveEntry) & { moduleAsset?: boolean; projectAsset?: boolean; resRef?: string; projectResourcePath?: string; projectResourceModule?: string };

export function canPlaceAsset(asset: Asset) {
  return Object.hasOwn(kinds, asset.ext);
}

export function dragSceneAsset(transfer: DataTransfer, asset: Asset) {
  if (!canPlaceAsset(asset)) return;
  transfer.setData(SCENE_ASSET_MIME, JSON.stringify(asset));
  transfer.effectAllowed = "copy";
}

function isGamePath(path: unknown): path is string {
  return typeof path === "string" && !/^[/\\]|:/.test(path) &&
    !path.split(/[/\\]/).some(part => part === ".." || part === ".");
}

export async function dropSceneAsset(data: string, position?: Vector3) {
  const session = ModuleSession.current;
  const asset = JSON.parse(data) as Asset;
  if (!asset || !canPlaceAsset(asset) || (!asset.moduleAsset && !asset.projectAsset && !isGamePath(asset.path)) ||
      ("archivePath" in asset && !isGamePath(asset.archivePath))) return;
  const resref = (asset.resRef || asset.name.replace(/\.[^.]+$/, "")).toLowerCase();
  if (!/^[a-z0-9_]{1,16}$/.test(resref)) throw new Error("The resource has an invalid KotOR name.");
  const type = kinds[asset.ext];
  const provider = getArchiveProvider();
  if (type !== "room") {
    const resourceType = KotOR.ResourceTypes[asset.ext];
    const sameProjectModule = !session?.data.memoryScene && asset.projectResourceModule === session?.data.name;
    const local = asset.projectResourcePath && sameProjectModule
      ? await readModuleAsset(resref, resourceType).catch((): undefined => undefined) : undefined;
    const template = local ?? (asset.projectResourcePath ? await readIndexedProjectAsset(resref, resourceType, asset.projectResourceModule) : asset.projectAsset ? readGlobalAsset(resref, KotOR.ResourceTypes[asset.ext]) : asset.moduleAsset ? await readModuleAsset(resref, KotOR.ResourceTypes[asset.ext]) : "archivePath" in asset ? await provider.readResource(asset) :
      await KotOR.GameFileSystem.readFile(asset.path));
    const referenceTemplate = (asset.projectAsset || asset.moduleAsset) &&
      (!asset.projectResourceModule || sameProjectModule);
    if (ModuleSession.current === session) await addSceneObject(type, resref, { position, template, referenceTemplate });
    return;
  }

  const entries = "archivePath" in asset ? await provider.listContents(asset.archivePath, asset.archiveType) : undefined;
  const directory = asset.path.replace(/\\/g, "/").split("/").slice(0, -1).join("/");
  const looseEntries = entries || asset.moduleAsset || asset.projectAsset ? [] : await KotOR.GameFileSystem.readdir(directory).catch(() => [] as string[]);
  const roomAssets = new Map<number, Uint8Array>();
  for (const extension of ["mdl", "mdx", "wok"] as const) {
    const resType = KotOR.ResourceTypes[extension];
    let bytes: Uint8Array | undefined;
    if (asset.projectResourcePath) {
      bytes = await readIndexedProjectAsset(resref, resType, asset.projectResourceModule).catch((): undefined => undefined);
    } else if (asset.projectAsset) {
      try { bytes = readGlobalAsset(resref, resType); } catch { /* fall through */ }
    } else if (asset.moduleAsset) {
      bytes = await readModuleAsset(resref, resType).catch((): undefined => undefined);
    } else if (entries) {
      const sibling = entries.find(entry => entry.resType === resType && entry.resRef.toLowerCase() === resref);
      if (sibling) bytes = await provider.readResource(sibling);
    } else {
      const filename = looseEntries.map(path => path.split(/[\\/]/).pop()).find(name =>
        name?.toLowerCase() === `${resref}.${extension}`
      );
      const sibling = filename ? (directory ? `${directory}/${filename}` : filename) :
        asset.path.replace(/\.[^.]+$/, `.${extension}`);
      bytes = await KotOR.GameFileSystem.readFile(sibling).catch((): undefined => undefined);
    }
    if (!bytes?.length) {
      bytes = await KotOR.ResourceLoader.loadResource(resType, resref).catch((): undefined => undefined);
    }
    if (!bytes?.length) throw new Error(`"${resref}" needs an MDL, MDX and WOK to be placed as a room. Missing ${extension.toUpperCase()}.`);
    roomAssets.set(resType, bytes);
  }
  if (ModuleSession.current === session) await addSceneObject("room", resref, { position, roomAssets });
}

export async function placeProjectResource(resource: IndexedResource, position?: Vector3) {
  const name = `${resource.resref}.${resource.ext}`;
  await dropSceneAsset(JSON.stringify({
    name, ext: resource.ext, resRef: resource.resref, path: resource.file,
    moduleAsset: !!resource.module, projectAsset: !resource.module,
    projectResourcePath: resource.file, projectResourceModule: resource.module, isDir: false,
  }), position);
}
