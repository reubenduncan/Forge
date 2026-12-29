import { open, readFile, readdir, realpath } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { keyBifIndex, readKeyIndex } from "@/resource/keyIndex";
import { ResourceTypes } from "@/resource/ResourceTypes";
import { resourceKey } from "@/apps/forge/module/moduleResource";
import type { ReadGameResource } from "@/apps/forge/project/projectData";

async function readRange(file: FileHandle, offset: number, length: number) {
  const buffer = Buffer.alloc(length);
  let total = 0;
  while (total < length) {
    const { bytesRead } = await file.read(buffer, total, length - total, offset + total);
    if (!bytesRead) throw new Error("Truncated BIF resource.");
    total += bytesRead;
  }
  return buffer;
}

async function readBifTable(filename: string, fileSize: number) {
  const file = await open(filename, "r");
  try {
    const header = await readRange(file, 0, 20);
    if (header.toString("ascii", 0, 8) !== "BIFFV1  ") throw new Error(`Invalid BIF header in ${filename}.`);
    const count = header.readUInt32LE(8);
    const start = header.readUInt32LE(16);
    if (start < 20 || start + count * 16 > fileSize) throw new Error(`Invalid BIF table in ${filename}.`);
    const table = await readRange(file, start, count * 16);
    const resources = new Map<number, { offset: number; size: number; type: number }>();
    for (let row = 0; row < table.length; row += 16) {
      const id = table.readUInt32LE(row);
      const offset = table.readUInt32LE(row + 4);
      const size = table.readUInt32LE(row + 8);
      const type = table.readUInt32LE(row + 12);
      if (offset + size > fileSize) throw new Error(`Invalid BIF resource in ${filename}.`);
      resources.set(id, { offset, size, type });
    }
    return { filename, resources };
  } finally {
    await file.close();
  }
}

/** Case-insensitive resource lookup against a read-only game installation, with lazy BIF tables. */
export async function openGameResources(directory: string, game?: "kotor" | "tsl") {
  const root = await realpath(directory);
  const directoryEntries = new Map<string, Promise<Map<string, string>>>();
  const resolve = async (resource: string) => {
    let parent = root;
    for (const component of resource.split(/[\\/]/)) {
      if (!component || component === "." || component === ".." || component.includes(":")) throw new Error("Invalid game resource path.");
      let entries = directoryEntries.get(parent);
      if (!entries) {
        entries = readdir(parent).then(files => new Map(files.sort().map(file => [file.toLowerCase(), file])));
        directoryEntries.set(parent, entries);
      }
      const match = (await entries).get(component.toLowerCase());
      if (!match) return undefined;
      parent = join(parent, match);
    }
    const actual = await realpath(parent);
    const rel = relative(root, actual);
    if (rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel)) {
      throw new Error(`Game resource escapes the game directory: ${resource}.`);
    }
    return actual;
  };

  const keyPath = await resolve("chitin.key");
  if (!keyPath) throw new Error("The game directory must contain chitin.key.");
  const { bifs, keys } = readKeyIndex(await readFile(keyPath));
  const archives = new Set(bifs.map(bif => bif.filename.split(/[\\/]/).at(-1).toLowerCase()));
  const hasKotorMarker = archives.has("party.bif") && archives.has("items.bif");
  const hasTslMarker = archives.has("dialogs.bif");
  if ((game === "kotor" && hasTslMarker && !hasKotorMarker) ||
      (game === "tsl" && hasKotorMarker && !hasTslMarker)) {
    throw new Error(`The game installation does not match the project's ${game} target.`);
  }
  const index = new Map(keys.map(key => [resourceKey(key.resRef, key.resType), key]));
  const tables = new Map<number, Promise<Awaited<ReturnType<typeof readBifTable>>>>();

  const read: ReadGameResource = async (resref, type) => {
    const ext = ResourceTypes.getKeyByValue(type);
    if (ext) {
      const override = await resolve(`override/${resref}.${ext}`);
      if (override) return readFile(override);
    }
    if (type === ResourceTypes.tlk && ["dialog", "dialogf"].includes(resref)) {
      const talkTable = await resolve(`${resref}.tlk`);
      if (talkTable) return readFile(talkTable);
    }
    const entry = index.get(resourceKey(resref, type));
    if (!entry) return undefined;
    const bifIndex = keyBifIndex(entry.resId);
    let table = tables.get(bifIndex);
    if (!table) {
      table = (async () => {
        const bif = bifs[bifIndex];
        if (!bif) throw new Error(`Missing BIF index for ${resref}.`);
        const filename = await resolve(bif.filename);
        if (!filename) throw new Error(`Missing game archive ${bif.filename}.`);
        const file = await open(filename, "r");
        const size = await file.stat().then(stat => stat.size).finally(() => file.close());
        return readBifTable(filename, size);
      })();
      tables.set(bifIndex, table);
    }
    const { filename, resources } = await table;
    const resource = resources.get(entry.resId);
    if (!resource || resource.type !== type) throw new Error(`Missing ${resref}.${ext} in ${filename}.`);
    const file = await open(filename, "r");
    try {
      return await readRange(file, resource.offset, resource.size);
    } finally {
      await file.close();
    }
  };
  return { read, keys };
}
