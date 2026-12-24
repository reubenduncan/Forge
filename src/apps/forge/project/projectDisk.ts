import * as fs from "fs";
import * as path from "path";
import { writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";

function segments(relative: string) {
  const parts = relative.split("/").filter(Boolean);
  if (parts.some(part => part === "." || part === ".." || /[\\:]/.test(part))) throw new Error("Invalid project path.");
  return parts;
}

function missing(error: any) {
  return error?.code === "ENOENT" || error?.name === "NotFoundError" || /ENOENT/.test(String(error));
}

const readDisk = (filename: string) => new Promise<Uint8Array>((resolve, reject) =>
  fs.readFile(filename, (error, buffer) => error ? reject(error) : resolve(new Uint8Array(buffer))));
const unlinkDisk = (filename: string) => new Promise<void>((resolve, reject) =>
  fs.unlink(filename, error => error ? reject(error) : resolve()));

async function browserDirectory(target: FileSystemDirectoryHandle, parts: string[]) {
  for (const part of parts) target = await target.getDirectoryHandle(part);
  return target;
}

export async function readProjectFile(target: ExportTarget, relative: string): Promise<Uint8Array> {
  const parts = segments(relative);
  if (target.type === "electron") return readDisk(path.join(target.path, ...parts));
  const filename = parts.pop();
  const directory = await browserDirectory(target.handle, parts);
  return new Uint8Array(await (await (await directory.getFileHandle(filename)).getFile()).arrayBuffer());
}

export async function listProjectDirectory(target: ExportTarget, relative = "") {
  const parts = segments(relative);
  try {
    if (target.type === "electron") {
      const entries = await new Promise<fs.Dirent[]>((resolve, reject) => fs.readdir(path.join(target.path, ...parts), { withFileTypes: true }, (error, entries) => error ? reject(error) : resolve(entries)));
      return entries.filter(entry => entry.isFile() || entry.isDirectory()).map(entry => ({ name: entry.name, directory: entry.isDirectory() }));
    }
    const directory = await browserDirectory(target.handle, parts);
    const entries: { name: string; directory: boolean }[] = [];
    for await (const entry of directory.values()) entries.push({ name: entry.name, directory: entry.kind === "directory" });
    return entries;
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

export async function ensureProjectDirectory(target: ExportTarget, relative: string) {
  const parts = segments(relative);
  if (target.type === "electron") {
    await new Promise<void>((resolve, reject) =>
      fs.mkdir(path.join(target.path, ...parts), { recursive: true }, error => error ? reject(error) : resolve()));
  } else {
    let directory = target.handle;
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  }
}

export async function writeProjectFile(target: ExportTarget, relative: string, buffer: Uint8Array) {
  segments(relative);
  if (target.type === "electron") {
    const destination = path.join(target.path, relative);
    const temporary = relative + ".tmp-" + crypto.randomUUID();
    try {
      await writeFile(temporary, buffer, target);
      await new Promise<void>((resolve, reject) =>
        fs.rename(path.join(target.path, temporary), destination, error => error ? reject(error) : resolve()));
    } finally {
      await unlinkDisk(path.join(target.path, temporary)).catch(() => {});
    }
  } else {
    await writeFile(relative, buffer, target);
  }
}

export async function removeProjectFile(target: ExportTarget, relative: string) {
  const parts = segments(relative);
  try {
    if (target.type === "electron") await unlinkDisk(path.join(target.path, ...parts));
    else {
      const filename = parts.pop();
      const directory = await browserDirectory(target.handle, parts);
      await directory.removeEntry(filename);
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

export const readJson = async <T,>(target: ExportTarget, relative: string): Promise<T> =>
  JSON.parse(new TextDecoder().decode(await readProjectFile(target, relative)));
export const writeJson = (target: ExportTarget, relative: string, value: unknown) =>
  writeProjectFile(target, relative, new TextEncoder().encode(JSON.stringify(value, null, 2) + "\n"));

export function validateProjectEntryName(name: string) {
  if (!name || name === "." || name === ".." || /[\\/:*?"<>|\x00-\x1f]/.test(name) || /[. ]$/.test(name)) {
    throw new Error("Invalid file or folder name.");
  }
}

/** Rename within the same directory. Preserve the source if browser copying fails. */
export async function renameProjectEntry(target: ExportTarget, relative: string, name: string) {
  const parts = segments(relative);
  const previous = parts.pop();
  validateProjectEntryName(name);
  if (!previous) throw new Error("Select a project file or folder.");
  if (previous === name) return;
  const parent = parts.join("/");
  const entries = await listProjectDirectory(target, parent);
  const source = entries.find(entry => entry.name === previous);
  if (!source) throw new Error("The project entry no longer exists.");
  if (entries.some(entry => entry.name !== previous && entry.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`An entry named ${name} already exists.`);
  }
  if (target.type === "electron") {
    const names = await new Promise<string[]>((resolve, reject) => fs.readdir(path.join(target.path, ...parts), (error, names) => error ? reject(error) : resolve(names)));
    if (names.some(entry => entry !== previous && entry.toLowerCase() === name.toLowerCase())) throw new Error(`An entry named ${name} already exists.`);
    await new Promise<void>((resolve, reject) => fs.rename(path.join(target.path, ...parts, previous),
      path.join(target.path, ...parts, name), error => error ? reject(error) : resolve()));
    return;
  }
  const directory = await browserDirectory(target.handle, parts);
  const copy = async (from: FileSystemHandle, to: FileSystemDirectoryHandle, basename: string) => {
    if (from.kind === "file") {
      const file = await (from as FileSystemFileHandle).getFile();
      const writer = await (await to.getFileHandle(basename, { create: true })).createWritable();
      await writer.write(file);
      await writer.close();
    } else {
      const child = await to.getDirectoryHandle(basename, { create: true });
      for await (const entry of (from as FileSystemDirectoryHandle).values()) await copy(entry, child, entry.name);
    }
  };
  const handle = source.directory ? await directory.getDirectoryHandle(previous) : await directory.getFileHandle(previous);
  // A case-only rename on a case-insensitive filesystem needs an intermediate name.
  const temporary = previous.toLowerCase() === name.toLowerCase() ? `forge-rename-${crypto.randomUUID()}` : name;
  try { await copy(handle, directory, temporary); }
  catch (error) { await directory.removeEntry(temporary, { recursive: true }).catch(() => {}); throw error; }
  try { await directory.removeEntry(previous, { recursive: source.directory }); }
  catch (error) { throw new Error(`Could not remove ${previous} after copying. The copy is at ${temporary}. ${String(error)}`); }
  if (temporary !== name) {
    const copied = source.directory ? await directory.getDirectoryHandle(temporary) : await directory.getFileHandle(temporary);
    try { await copy(copied, directory, name); }
    catch (error) {
      await directory.removeEntry(name, { recursive: true }).catch(() => {});
      throw new Error(`Could not complete the rename. The source is preserved as ${temporary}. ${String(error)}`);
    }
    await directory.removeEntry(temporary, { recursive: true });
  }
}

export async function deleteProjectEntry(target: ExportTarget, relative: string) {
  const parts = segments(relative);
  const name = parts.pop();
  if (!name) throw new Error("Select a project file or folder.");
  const entry = (await listProjectDirectory(target, parts.join("/"))).find(item => item.name === name);
  if (!entry) throw new Error("The project entry no longer exists.");
  if (target.type === "browser") {
    const directory = await browserDirectory(target.handle, parts);
    await directory.removeEntry(name, { recursive: entry.directory });
  } else if (entry.directory) {
    await new Promise<void>((resolve, reject) => fs.rm(path.join(target.path, ...parts, name), { recursive: true }, error => error ? reject(error) : resolve()));
  } else await unlinkDisk(path.join(target.path, ...parts, name));
}
