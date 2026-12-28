import { getFileSystemProvider } from "./provider";
import { getArchiveProvider } from "./archiveProvider";
import { extToArchiveType, type ArchiveEntry } from "./archiveTypes";
import { extOf, type DirListing } from "./fileTree";
import { listProjectDirectory } from "@/apps/forge/project/projectDisk";
import type { ProjectSession } from "@/apps/forge/project/projectData";

interface AssetSearchEntry { path: string; ext: string }

let gameIndex: { key: string; request: Promise<AssetSearchEntry[]>; controller: AbortController } | undefined;

export function invalidateGameAssetIndex() {
  gameIndex?.controller.abort();
  gameIndex = undefined;
}

export function indexGameAssets(key: string, refresh = false) {
  if (gameIndex?.key === key) return gameIndex.request;
  invalidateGameAssetIndex();
  const controller = new AbortController();
  const signal = controller.signal;
  const fs = getFileSystemProvider();
  const archives = getArchiveProvider();
  const request = (async () => {
    const results: AssetSearchEntry[] = [];
    const archiveFiles: AssetSearchEntry[] = [];
    const dirs = [""];
    for (let offset = 0; offset < dirs.length;) {
      signal.throwIfAborted();
      const listings = await Promise.all(dirs.slice(offset, offset + 8).map(path =>
        fs.listDir(path).catch((): DirListing => ({ dirs: [], files: [] }))));
      offset += listings.length;
      for (const listing of listings) {
        dirs.push(...listing.dirs.map(dir => dir.path));
        for (const file of listing.files) {
          results.push(file);
          if (extToArchiveType(file.ext)) archiveFiles.push(file);
        }
      }
    }
    for (let offset = 0; offset < archiveFiles.length; offset += 8) {
      signal.throwIfAborted();
      const listings = await Promise.all(archiveFiles.slice(offset, offset + 8).map(file =>
        archives.listContents(file.path, extToArchiveType(file.ext), refresh).catch((): ArchiveEntry[] => [])));
      for (const entries of listings) for (const entry of entries) results.push(entry);
    }
    return results;
  })();
  gameIndex = { key, request, controller };
  return request;
}

export async function indexProjectAssets(project: ProjectSession, signal: AbortSignal) {
  const files: AssetSearchEntry[] = [];
  const dirs = [""];
  for (const path of dirs) {
    signal.throwIfAborted();
    for (const entry of await listProjectDirectory(project.target, path)) {
      const child = path ? `${path}/${entry.name}` : entry.name;
      if (entry.directory) {
        if (entry.name !== ".git") dirs.push(child);
      } else {
        files.push({ path: child, ext: /^modules\/[a-z0-9_]{1,16}\.json$/i.test(child)
          ? "module" : project.resourceFiles.get(child)?.ext ?? extOf(entry.name) });
      }
    }
  }
  return files;
}

export function matchAssetPaths(files: readonly AssetSearchEntry[], search: string, accepts: (extension: string, path: string) => boolean) {
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const paths = new Set<string>();
  let count = 0;
  for (const file of files) {
    if (!accepts(file.ext, file.path) || !terms.every(term => file.path.toLowerCase().includes(term))) continue;
    count++;
    let path = file.path;
    while (path && !paths.has(path)) {
      paths.add(path);
      const slash = path.lastIndexOf("/");
      path = slash === -1 ? "" : path.slice(0, slash);
    }
  }
  return { paths, count };
}
