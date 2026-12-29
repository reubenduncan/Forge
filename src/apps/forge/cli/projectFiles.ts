import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ignoredResourcePath, PROJECT_FILE, type ProjectSession } from "@/apps/forge/project/projectData";

export function artifact(path: string, bytes: Uint8Array) {
  return { path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function revision(root: string, project: ProjectSession) {
  const hash = createHash("sha256");
  const scan = async (directory: string) => {
    const entries = await readdir(join(root, directory), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const file = directory ? `${directory}/${entry.name}` : entry.name;
      if (ignoredResourcePath(project, file)) continue;
      if (entry.isDirectory()) await scan(file);
      else if (entry.isFile()) {
        let bytes: Uint8Array;
        if (file === PROJECT_FILE) {
          const { lastModule, buildOutputs, ...settings } = project.settings;
          bytes = new TextEncoder().encode(JSON.stringify(settings));
        } else bytes = await readFile(join(root, file));
        hash.update(JSON.stringify([file, artifact(file, bytes).sha256]));
      }
    }
  };
  await scan("");
  return `sha256:${hash.digest("hex")}`;
}

export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

export async function withProjectLock<T>(root: string, work: () => Promise<T>) {
  const lock = join(root, ".forge-cli.lock");
  const handle = await open(lock, "wx");
  try {
    await handle.writeFile(String(process.pid));
    return await work();
  } finally {
    await handle.close();
    await rm(lock);
  }
}

async function checkDestination(root: string, file: string) {
  const parts = file.split("/");
  let location = root;
  for (const [index, part] of parts.entries()) {
    if (!part || part === "." || part === ".." || /[\\:]/.test(part)) throw new Error(`Invalid output path ${file}.`);
    location = join(location, part);
    const info = await lstat(location).catch((error: unknown) => {
      if (isMissing(error)) return undefined as undefined;
      throw error;
    });
    if (!info) return;
    if (index === parts.length - 1 ? !info.isFile() : !info.isDirectory()) {
      throw new Error(`Refusing to publish through a non-file or symbolic link: ${location}.`);
    }
  }
}

/** Stage all bytes and retain the previous files until the last rename succeeds. */
export async function publish(root: string, files: ReadonlyMap<string, Uint8Array>, retired: string[] = []) {
  const destinations = [...new Set([...files.keys(), ...retired])];
  for (const path of destinations) await checkDestination(root, path);
  const stage = await mkdtemp(join(root, ".forge-cli-stage-"));
  const replaced: { destination: string; backup: string; existed: boolean }[] = [];
  let keepForRecovery = false;
  try {
    for (const [path, bytes] of files) {
      const file = join(stage, "new", path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    for (const path of destinations) {
      const destination = join(root, path);
      const backup = join(stage, "previous", path);
      await mkdir(dirname(backup), { recursive: true });
      let existed = true;
      try { await rename(destination, backup); }
      catch (error) { if (!isMissing(error)) throw error; existed = false; }
      replaced.push({ destination, backup, existed });
      if (files.has(path)) {
        await mkdir(dirname(destination), { recursive: true });
        await rename(join(stage, "new", path), destination);
      }
    }
  } catch (error) {
    const failures: unknown[] = [];
    for (const { destination, backup, existed } of replaced.reverse()) {
      try {
        if (existed) await rename(backup, destination);
        else await rm(destination, { force: true });
      } catch (failure) { failures.push(failure); }
    }
    if (failures.length) {
      keepForRecovery = true;
      throw new AggregateError([error, ...failures], `Build rollback incomplete. Previous files are under ${stage}.`);
    }
    throw error;
  } finally {
    if (!keepForRecovery) await rm(stage, { recursive: true, force: true });
  }
}
