// NOTE: keep this module free of engine imports so the pure helpers stay
// unit-testable under jest (node). The real provider lives in
// GameFileSystemProvider.ts, which imports the engine.

/** A single entry (file or directory) in the game file tree. */
export interface FsEntry {
  /** Display name (basename incl. extension). */
  name: string;
  /** Path relative to the game root, using forward slashes. */
  path: string;
  isDir: boolean;
  /** Lowercased extension without dot ("" for directories / extensionless). */
  ext: string;
}

export interface DirListing {
  dirs: FsEntry[];
  files: FsEntry[];
}

/** Lazily lists a single directory level relative to the game root. */
export interface FileSystemProvider {
  listDir(relPath: string): Promise<DirListing>;
}

/** Last path segment, tolerant of forward/back slashes and trailing slashes. */
export function basename(p: string): string {
  const norm = p.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function joinRel(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

/**
 * Normalizes raw `GameFileSystem.readdir` output into immediate children.
 *
 * `readdir` returns full game-root-relative paths, and the browser backend
 * prefixes the root folder name at the top level while Electron does not — so we
 * key purely off the basename of each returned entry and rebuild child paths
 * from `parentRelPath`. Pure + deterministic for unit testing.
 */
export function deriveChildren(
  parentRelPath: string,
  dirPaths: string[],
  allPaths: string[]
): DirListing {
  const dirNames = new Set(dirPaths.map(basename));
  const seen = new Set<string>();

  const dirs: FsEntry[] = [];
  const files: FsEntry[] = [];

  // Directories
  for (const name of dirNames) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    dirs.push({ name, path: joinRel(parentRelPath, name), isDir: true, ext: "" });
  }

  // Files = everything that isn't a directory
  for (const p of allPaths) {
    const name = basename(p);
    if (!name || dirNames.has(name)) continue;
    if (seen.has(`f:${name}`)) continue;
    seen.add(`f:${name}`);
    files.push({
      name,
      path: joinRel(parentRelPath, name),
      isDir: false,
      ext: extOf(name),
    });
  }

  const byName = (a: FsEntry, b: FsEntry) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  dirs.sort(byName);
  files.sort(byName);

  return { dirs, files };
}
