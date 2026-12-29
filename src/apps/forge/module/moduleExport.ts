import * as fs from "fs";
import * as path from "path";
import { connectRoomWalkmeshes } from "./roomConnections";
import { isMainResource, SCENE_MANIFEST, type ResourcePart, type SceneFolderManifest } from "./sceneFolder";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import * as KotOR from "@/apps/forge/KotOR";
import { ModuleSession } from "./ModuleSession";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";

export { resourceKey, type ModuleResource } from "./moduleResource";
import { nativeResrefPattern, resourceKey, validNativeResref, type ModuleResource } from "./moduleResource";

export async function collectResources(session: ModuleSession) {
  const module = getSceneController().module;
  if (!module || module.area.git !== session.payload.git) throw new Error("Wait for the scene to finish loading.");
  const { area } = module;
  const RT = KotOR.ResourceTypes;
  const { ifoResref, areResref, gitResref } = session.data;
  const edits = new Map<string, ModuleResource>();
  const set = (resref: string, type: number, buffer: Uint8Array, part: ModuleResource["part"] = "main") => {
    if (!validNativeResref(resref)) throw new Error(`Invalid archive resource name "${resref}".`);
    edits.set(resourceKey(resref, type), { resref, type, buffer, part });
  };
  for (const [key, { resref, type, buffer, part }] of session.importedResources) {
    if (!session.retiredResources.has(key)) set(resref, type, buffer, part);
  }
  set(ifoResref, RT.ifo, module.ifo.getExportBuffer());
  set(areResref, RT.are, area.are.getExportBuffer());
  set(gitResref, RT.git, area.git.getExportBuffer());
  if (session.payload.pth) set(areResref, RT.pth, session.payload.pth.getExportBuffer(), "companion");
  for (const { resref, type, gff, part } of session.editedResources.values()) {
    const dialogue = session.payload.dialogueArchive?.hasResource(resref, type);
    set(resref, type, gff.getExportBuffer(), part ?? (dialogue ? "dialogue" : "companion"));
  }

  for (const texture of session.geometryTextures.values()) set(texture.resref, texture.type, texture.buffer, "companion");

  const layout = area.layout;
  if (layout) {
    const originalNames = layout.rooms.map(room => room.name.toLowerCase());
    const rooms = area.rooms.slice();
    for (const room of rooms) {
      for (const [type, buffer] of room.geometryAssets) set(room.roomName, type, buffer);
    }
    const retained = new Set(rooms.map(room => room.roomName));
    const editedRooms = rooms.map(room => ({ name: room.roomName, position: room.position.clone() }));
    const byOriginal = new Map(rooms.filter(room => room.layoutName).map(room => [room.layoutName, room]));
    const ordered = [
      ...layout.rooms.flatMap(entry => {
        const name = entry.name.toLowerCase();
        const room = byOriginal.get(name);
        if (room) return [{ name: room.roomName, position: room.position.clone() }];
        return area.originalRoomNames.has(name) ? [] : [entry];
      }),
      ...editedRooms.filter((_, i) => !originalNames.includes(rooms[i].layoutName)),
    ];
    const names = ordered.map(room => room.name.toLowerCase());
    const topologyChanged = names.length !== originalNames.length ||
      names.some((name, i) => name !== originalNames[i]);
    const layoutChanged = topologyChanged || ordered.some((room, i) => !room.position.equals(layout.rooms[i].position));
    if (layoutChanged) {
      const output = Object.assign(new KotOR.LYTObject(), layout, {
        rooms: ordered,
        doorhooks: layout.doorhooks.flatMap(hook => {
          const originalName = hook.room.toLowerCase();
          const room = byOriginal.get(originalName);
          if (!room) return area.originalRoomNames.has(originalName) ? [] : [hook];
          const old = layout.rooms.find(entry => entry.name.toLowerCase() === originalName);
          const position = hook.position.clone();
          if (old) position.add(room.position).sub(old.position);
          return [{ ...hook, room: room.roomName, position }];
        }),
      });
      set(areResref, RT.lyt, output.export());
      if (topologyChanged) {
        const visibleRooms = names.filter(name => retained.has(name));
        const visibility = visibleRooms.flatMap(name => [
          `${name} ${visibleRooms.length - 1}`,
          ...visibleRooms.filter(other => other !== name).map(other => `  ${other}`),
        ]);
        set(areResref, RT.vis, new TextEncoder().encode(visibility.join("\n") + "\n"));
      }
    }
    if (layoutChanged || rooms.some(room => room.editedGeometry || room.geometryAssets.has(RT.wok))) {
      for (const [name, buffer] of connectRoomWalkmeshes(rooms, layout.rooms, ordered)) {
        set(name, RT.wok, buffer);
      }
    }
  }

  const resources = new Map<string, ModuleResource>();
  for (const [index, archive] of module.archives.entries()) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const { resRef, resType } of entries) {
      const key = resourceKey(resRef, resType);
      if (resources.has(key) || edits.has(key) || session.retiredResources.has(key)) continue;
      const buffer = await archive.getResourceBufferByResRef(resRef, resType);
      if (!buffer) throw new Error(`Failed to read resource ${resRef} (${resType}).`);
      const main = archive instanceof KotOR.RIMObject ? index === 0 :
        isMainResource(resType);
      const part = archive === session.payload.dialogueArchive ? "dialogue" : main ? "main" : "companion";
      resources.set(key, { resref: resRef, type: resType, buffer, part });
    }
  }
  for (const [key, resource] of edits) resources.set(key, resource);
  const layoutKey = resourceKey(areResref, RT.lyt);
  if (layout && !resources.has(layoutKey)) {
    resources.set(layoutKey, { resref: areResref, type: RT.lyt, buffer: layout.export(), part: "main" });
  }
  const visKey = resourceKey(areResref, RT.vis);
  if (area.visObject?.data && !resources.has(visKey)) {
    resources.set(visKey, { resref: areResref, type: RT.vis, buffer: area.visObject.data, part: "main" });
  }
  return [...resources.values()];
}

async function previousLooseFiles(target: ExportTarget): Promise<string[]> {
  try {
    const bytes = target.type === "electron"
      ? await new Promise<Uint8Array>((resolve, reject) =>
          fs.readFile(path.join(target.path, SCENE_MANIFEST), (error, data) => error ? reject(error) : resolve(data)))
      : new Uint8Array(await (await (await target.handle.getFileHandle(SCENE_MANIFEST)).getFile()).arrayBuffer());
    const manifest = JSON.parse(new TextDecoder().decode(bytes)) as SceneFolderManifest;
    const filename = new RegExp(`^${nativeResrefPattern}\\.[a-z0-9_]+$`, "i");
    return Object.keys(manifest.parts ?? {}).filter(name => filename.test(name));
  } catch {
    return [];
  }
}

async function removeLooseFile(name: string, target: ExportTarget) {
  if (target.type === "browser") {
    await target.handle.removeEntry(name);
  } else {
    await new Promise<void>((resolve, reject) =>
      fs.unlink(path.join(target.path, name), error => error ? reject(error) : resolve()));
  }
}

export async function exportModule(format: "loose" | "mod" | "rim") {
  const session = ModuleSession.current;
  if (!session) return;
  const scene = getSceneController().module;
  if (format !== "loose" && scene?.area.git === session.payload.git && !scene.area.rooms.length) {
    throw new Error("Add a room before building a playable module.");
  }
  const name = session.data.name;
  if (!/^[a-z0-9_]{1,16}$/i.test(name)) throw new Error("The module filename must be a valid KotOR resource name.");
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Choose module output directory" });
  if (!directory?.path || ModuleSession.current !== session) return;
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  const revision = session.revision;
  const retired = new Set(session.retiredResources);
  const resources = await collectResources(session);
  const files = new Map<string, Uint8Array>();
  if (format === "loose") {
    const manifest: SceneFolderManifest = { name, parts: {} };
    for (const resource of resources) {
      const extension = KotOR.ResourceTypes.getKeyByValue(resource.type);
      if (!extension) throw new Error(`Unknown file extension for ${resource.resref} (type ${resource.type}).`);
      const filename = `${resource.resref}.${extension}`;
      files.set(filename, resource.buffer);
      manifest.parts[filename.toLowerCase()] = resource.part;
    }
    files.set(SCENE_MANIFEST, new TextEncoder().encode(JSON.stringify(manifest, null, 2) + "\n"));
  } else if (format === "mod") {
    const archive = new KotOR.ERFObject();
    for (const { resref, type, buffer } of resources) archive.addResource(resref, type, buffer);
    files.set(`${name}.mod`, archive.getExportBuffer());
  } else {
    files.set(`${name}.rim`, KotOR.RIMObject.build(resources.filter(resource => resource.part === "main")));
    files.set(`${name}_s.rim`, KotOR.RIMObject.build(resources.filter(resource => resource.part === "companion")));
    const dialogue = resources.filter(resource => resource.part === "dialogue");
    if (dialogue.length) {
      const archive = new KotOR.ERFObject();
      archive.header.fileType = "ERF ";
      for (const { resref, type, buffer } of dialogue) archive.addResource(resref, type, buffer);
      files.set(`${name}_dlg.erf`, archive.getExportBuffer());
    }
  }
  const stale: string[] = [];
  if (format === "loose" && retired.size) {
    for (const name of await previousLooseFiles(target)) {
      const separator = name.lastIndexOf(".");
      const type = KotOR.ResourceTypes[name.slice(separator + 1)];
      if (!files.has(name) && retired.has(resourceKey(name.slice(0, separator), type)) && await fileExists(name, target)) {
        stale.push(name);
      }
    }
  }
  const existing = await Promise.all([...files.keys()].map(async file => await fileExists(file, target) ? file : undefined));
  const replacing = existing.filter(Boolean);
  if (replacing.length || stale.length) {
    const changes = [...stale.map(file => `Remove ${file}`), ...replacing.map(file => `Replace ${file}`)];
    const preview = changes.slice(0, 8);
    const remaining = changes.length - preview.length;
    if (remaining) preview.push(`…and ${remaining} more`);
    if (!window.confirm(`Update ${changes.length} existing file(s)?\n\n${preview.join("\n")}`)) return;
  }
  for (const [file, buffer] of files) {
    if (file !== SCENE_MANIFEST) await writeFile(file, buffer, target);
  }
  for (const file of stale) await removeLooseFile(file, target);
  if (format === "loose") await writeFile(SCENE_MANIFEST, files.get(SCENE_MANIFEST), target);
  session.savedRevision = revision;
  return true;
}
