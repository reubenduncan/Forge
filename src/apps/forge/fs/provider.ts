import { FileSystemProvider } from "@/apps/forge/fs/fileTree";
import { GameFileSystemProvider } from "@/apps/forge/fs/GameFileSystemProvider";
import { MockFileSystemProvider } from "@/apps/forge/fs/MockFileSystemProvider";

let provider: FileSystemProvider | null = null;

/** True when running the UI preview mode (no real game files). */
export function isPreviewMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("ui") === "preview";
  } catch {
    return false;
  }
}

/** Returns the active filesystem provider (mock in preview, real otherwise). */
export function getFileSystemProvider(): FileSystemProvider {
  if (!provider) {
    provider = isPreviewMode()
      ? new MockFileSystemProvider()
      : new GameFileSystemProvider();
  }
  return provider;
}
