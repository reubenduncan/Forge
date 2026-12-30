import { app, safeStorage } from "electron";
import { readFile, rm, writeFile } from "fs/promises";
import { join } from "path";

export function createApiKeyStore(provider: "elevenlabs" | "fal") {
  let sessionKey: string | undefined;
  const path = () => join(app.getPath("userData"), `forge-${provider}-key.dat`);
  const canStore = () => safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");

  async function get() {
    if (sessionKey !== undefined) return sessionKey;
    if (!canStore()) return "";
    const bytes = await readFile(path()).catch((error: NodeJS.ErrnoException): undefined => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    return bytes ? safeStorage.decryptString(bytes) : "";
  }

  async function save(value: string) {
    if (typeof value !== "string") throw new Error("Expected an API key.");
    const key = value.trim();
    const persistent = canStore();
    if (!key) await rm(path(), { force: true });
    else if (persistent) await writeFile(path(), safeStorage.encryptString(key), { mode: 0o600 });
    sessionKey = key;
    return { configured: !!key, persistent };
  }

  return { get, save };
}
