import * as KotOR from "@/KotOR";
import { getArchiveProvider } from "./archiveProvider";
import { extToArchiveType, type ArchiveEntry } from "./archiveTypes";
import { getFileSystemProvider } from "./provider";
import type { DirListing } from "./fileTree";
import type { ResourceEntry } from "./selectedResource";

export function gameResourceResref(entry: ResourceEntry) {
  return (entry.resRef ?? entry.name.replace(/\.[^.]+$/, "")).toLowerCase();
}

/** Resolve dependencies of a game file in its own archive/directory first.
 * The active project and module resource caches are deliberately bypassed. */
export function gameResourceDependencies(entry: ResourceEntry) {
  const provider = getArchiveProvider();
  const directories = new Map<string, Promise<Map<string, string>>>();
  const archives = new Map<string, Promise<Map<string, ArchiveEntry>>>();
  const archivePaths: string[] = [];
  if (entry.isArchiveEntry && entry.archivePath) {
    archivePaths.push(entry.archivePath);
    if (/\.rim$/i.test(entry.archivePath)) {
      const base = entry.archivePath.replace(/(?:_s)?\.rim$/i, "");
      for (const path of [`${base}.rim`, `${base}_s.rim`]) {
        if (path.toLowerCase() !== entry.archivePath.toLowerCase()) archivePaths.push(path);
      }
    }
  }
  const parent = entry.path.replace(/\\/g, "/").split("/").slice(0, -1).join("/");
  const root = getFileSystemProvider().listDir("").catch((): DirListing => ({ dirs: [], files: [] }));
  const override = root.then(listing => listing.dirs.find(dir => dir.name.toLowerCase() === "override")?.path);
  const patch = root.then(listing => listing.files.find(file => file.name.toLowerCase() === "patch.erf")?.path);

  const directory = (path: string) => {
    if (!directories.has(path)) {
      directories.set(path, getFileSystemProvider().listDir(path).then(listing =>
        new Map(listing.files.map(file => [file.name.toLowerCase(), file.path]))).catch(() => new Map()));
    }
    return directories.get(path);
  };
  const archive = (path: string) => {
    if (!archives.has(path)) {
      const type = extToArchiveType(path.split(".").pop() ?? "");
      archives.set(path, (type ? provider.listContents(path, type) : Promise.resolve([] as ArchiveEntry[])).then(entries =>
        new Map(entries.map(resource => [resource.name.toLowerCase(), resource]))).catch(() => new Map()));
    }
    return archives.get(path);
  };

  return async (resref: string, extension: string): Promise<Uint8Array | undefined> => {
    const name = `${resref.toLowerCase()}.${extension}`;
    for (const path of archivePaths) {
      const resource = (await archive(path)).get(name);
      if (resource) return provider.readResource(resource);
    }
    if (!entry.isArchiveEntry) {
      const path = (await directory(parent)).get(name);
      if (path) return KotOR.GameFileSystem.readFile(path);
    }
    const overridePath = await override;
    if (overridePath !== undefined) {
      const path = (await directory(overridePath)).get(name);
      if (path) return KotOR.GameFileSystem.readFile(path);
    }
    const patchPath = await patch;
    if (patchPath && !archivePaths.includes(patchPath)) {
      const resource = (await archive(patchPath)).get(name);
      if (resource) return provider.readResource(resource);
    }
    const type = KotOR.ResourceTypes[extension];
    const key = KotOR.KEYManager.Key?.getFileKey(resref.toLowerCase(), type);
    if (key) return KotOR.KEYManager.Key.getFileBuffer(key);
    if (extension === "tpc") {
      for (const pack of ["swpc_tex_gui", "swpc_tex_tpa", "swpc_tex_tpb", "swpc_tex_tpc"]) {
        const archive = KotOR.ERFManager.ERFs.get(pack);
        const resource = archive?.getResourceInfo(resref, type);
        if (resource) return archive.getResourceBuffer(resource);
      }
    }
  };
}
