import * as KotOR from "@/apps/forge/KotOR";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { ForgeState } from "@/apps/forge/states/ForgeState";
import type { GameKey } from "@/apps/forge/store/forgeStore";

export interface ChooseDirResult {
  ok: boolean;
  /** Display path (disk path on Electron, folder name on browser). */
  path?: string;
}

/**
 * Opens the OS directory picker and persists the chosen game directory onto the
 * active profile + ConfigClient (mirroring the launcher/game flow). The caller
 * is responsible for re-initializing the engine (typically a page reload).
 */
export async function chooseGameDirectory(): Promise<ChooseDirResult> {
  const profile = KotOR.ApplicationProfile.profile || {};
  const key = profile.key || "kotor";

  if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
    const path = await window.electron.locate_game_directory({ key, directory: profile.directory });
    if (!path) return { ok: false };
    KotOR.ApplicationProfile.directory = path;
    profile.directory = path;
    try {
      KotOR.ConfigClient.set(`Profiles.${key}.directory`, path);
    } catch (e) {
      console.error("Failed to persist game directory", e);
    }
    ForgeState.saveState();
    return { ok: true, path };
  }

  const res = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Select Game Directory", mode: "readwrite" });
  if (!res?.handle) return { ok: false };
  const handle = res.handle as FileSystemDirectoryHandle;
  KotOR.ApplicationProfile.directoryHandle = handle;
  profile.directory_handle = handle;
  try {
    KotOR.ConfigClient.set(`Profiles.${key}.directory_handle`, handle);
  } catch (e) {
    console.error("Failed to persist game directory handle", e);
  }
  ForgeState.saveState();
  return { ok: true, path: handle.name };
}

/** Returns true if the currently configured directory contains chitin.key. */
export async function validateGameDirectory(): Promise<boolean> {
  try {
    return await KotOR.GameFileSystem.exists("chitin.key");
  } catch {
    return false;
  }
}

/**
 * Switches the active game version by navigating to the matching profile URL.
 * Each version (kotor/tsl) keeps its own stored directory, so a reload is the
 * cleanest way to re-init the engine against the right profile.
 */
export function applyGameVersion(key: GameKey): void {
  const url = new URL(window.location.href);
  url.searchParams.set("key", key);
  url.searchParams.delete("ui");
  window.location.href = url.toString();
}
