import { DirListing, FileSystemProvider, FsEntry, extOf } from "@/apps/forge/fs/fileTree";

/**
 * In-memory fake game directory used by the `?ui=preview` dev mode so the file
 * tree / module loading can be built and visually tested without real game files.
 * Mirrors a typical KotOR PC install layout.
 */
const TREE: Record<string, string[]> = {
  "": [
    "chitin.key",
    "swkotor.ini",
    "dialog.tlk",
    "modules/",
    "data/",
    "lips/",
    "movies/",
    "override/",
    "rims/",
    "saves/",
    "streamwaves/",
    "texturepacks/",
  ],
  modules: [
    "danm13.rim",
    "danm13_s.rim",
    "end_m01aa.mod",
    "tar_m02aa.mod",
    "tar_m03aa.mod",
    "unk_m44aa.mod",
    "STUNT_00.rim",
  ],
  data: ["2da.bif", "models.bif", "templates.bif", "textures.bif"],
  lips: ["localization.mod"],
  override: ["appearance.2da", "heads.2da", "k_inc_debug.nss"],
  rims: ["m12aa.rim", "m12aa_s.rim"],
};

export class MockFileSystemProvider implements FileSystemProvider {
  async listDir(relPath: string): Promise<DirListing> {
    const key = relPath.replace(/\\/g, "/").replace(/\/+$/, "");
    const raw = TREE[key] || [];
    const dirs: FsEntry[] = [];
    const files: FsEntry[] = [];
    for (const item of raw) {
      const isDir = item.endsWith("/");
      const name = isDir ? item.slice(0, -1) : item;
      const path = key ? `${key}/${name}` : name;
      if (isDir) dirs.push({ name, path, isDir: true, ext: "" });
      else files.push({ name, path, isDir: false, ext: extOf(name) });
    }
    return { dirs, files };
  }
}
