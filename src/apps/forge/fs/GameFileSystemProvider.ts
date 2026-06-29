import { GameFileSystem } from "@/KotOR";
import {
  DirListing,
  FileSystemProvider,
  deriveChildren,
} from "@/apps/forge/fs/fileTree";

/** Real provider backed by the engine's GameFileSystem (browser + Electron). */
export class GameFileSystemProvider implements FileSystemProvider {
  async listDir(relPath: string): Promise<DirListing> {
    const [dirPaths, allPaths] = await Promise.all([
      GameFileSystem.readdir(relPath, { list_dirs: true }) as Promise<string[]>,
      GameFileSystem.readdir(relPath, {}) as Promise<string[]>,
    ]);
    return deriveChildren(relPath, dirPaths, allPaths);
  }
}
