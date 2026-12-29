import { nativeResrefPattern } from "./moduleResource";
import * as fs from "fs";
import * as path from "path";
import { ResourceTypes, GFFObject, RIMObject, ERFObject } from "@/KotOR";

export const SCENE_MANIFEST = "forge-scene.json";
export type ResourcePart = "main" | "companion" | "dialogue";
export interface SceneFolderManifest {
  name: string;
  parts: Record<string, ResourcePart>;
}

export function isMainResource(type: number) {
  const { ifo, are, git, lyt, vis, wok, pth } = ResourceTypes;
  return [ifo, are, git, lyt, vis, wok, pth].includes(type);
}

export async function readSceneFolder(directory: string, handle?: FileSystemDirectoryHandle) {
  const files = new Map<string, () => Promise<Uint8Array>>();
  const add = (filename: string, read: () => Promise<Uint8Array>) => {
    const key = filename.toLowerCase();
    if (files.has(key)) throw new Error(`The folder has duplicate resource filenames for "${filename}".`);
    files.set(key, read);
  };
  if (handle) {
    for await (const file of handle.values()) {
      if (file.kind === "file") {
        add(file.name, async () => new Uint8Array(await (await (file as FileSystemFileHandle).getFile()).arrayBuffer()));
      }
    }
  } else {
    const entries = await new Promise<fs.Dirent[]>((resolve, reject) => {
      fs.readdir(directory, { withFileTypes: true }, (error, entries) => error ? reject(error) : resolve(entries));
    });
    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      const filename = entry.name;
      add(filename, () => new Promise<Uint8Array>((resolve, reject) => {
        fs.readFile(path.join(directory, filename), (error, bytes) => error ? reject(error) : resolve(bytes));
      }));
    }
  }

  const manifestReader = files.get(SCENE_MANIFEST);
  const manifest: SceneFolderManifest | undefined = manifestReader
    ? JSON.parse(new TextDecoder().decode(await manifestReader()))
    : undefined;
  const rt = ResourceTypes;
  const groups = { main: [], companion: [], dialogue: [] } as Record<
    ResourcePart, { resref: string; type: number; buffer: Uint8Array }[]
  >;
  const keys = new Set<string>();
  for (const [filename, read] of files) {
    const match = new RegExp(`^(${nativeResrefPattern})\\.([a-z0-9_]+)$`).exec(filename);
    if (!match || ["rim", "mod", "erf", "sav", "bif", "key", "json"].includes(match[2])) continue;
    const [, resref, extension] = match;
    const type: unknown = rt[extension];
    if (typeof type !== "number") continue;
    const key = `${type}:${resref}`;
    if (keys.has(key)) throw new Error(`Duplicate module resource "${filename}".`);
    keys.add(key);
    const savedPart = manifest?.parts?.[filename];
    const part = savedPart === "dialogue" || savedPart === "companion" || savedPart === "main"
      ? savedPart : isMainResource(type) ? "main" : "companion";
    groups[part].push({ resref, type, buffer: await read() });
  }
  return createSceneArchives(groups, manifest?.name);
}

export async function createSceneArchives(groups: Record<ResourcePart, { resref: string; type: number; buffer: Uint8Array }[]>, name?: string) {
  const rt = ResourceTypes;
  const ifoResource = groups.main.find(resource => resource.type === rt.ifo && resource.resref === "module");
  if (!ifoResource || ifoResource.buffer.length < 56) throw new Error("The scene folder needs a valid module.ifo.");
  const ifo = new GFFObject(ifoResource.buffer);
  const area = String(ifo.RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue() ?? "").toLowerCase();
  if (!area || ![rt.are, rt.git].every(type => groups.main.some(resource =>
    resource.type === type && resource.resref === area && resource.buffer.length >= 56))) {
    throw new Error(`The scene folder needs the .are and .git named by module.ifo (${area || "entry area missing"}).`);
  }

  const archive = await new RIMObject(RIMObject.build(groups.main)).load();
  const companion = await new RIMObject(RIMObject.build(groups.companion)).load();
  const archives: (RIMObject | ERFObject)[] = [archive, companion];
  let dialogueArchive: ERFObject | undefined;
  if (groups.dialogue.length) {
    const erf = new ERFObject();
    erf.header.fileType = "ERF ";
    for (const { resref, type, buffer } of groups.dialogue) erf.addResource(resref, type, buffer);
    dialogueArchive = await new ERFObject(erf.getExportBuffer()).load();
    archives.push(dialogueArchive);
  }
  return { archive, archives, dialogueArchive, area, name };
}
