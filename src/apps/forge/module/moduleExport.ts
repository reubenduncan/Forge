import { isMainResource, SCENE_MANIFEST, type ResourcePart, type SceneFolderManifest } from "./sceneFolder";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import * as KotOR from "@/apps/forge/KotOR";
import { ModuleSession } from "./ModuleSession";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";

interface Resource {
  resref: string;
  type: number;
  buffer: Uint8Array;
  part: ResourcePart;
}

export function resourceKey(resref: string, type: number) {
  return `${type}:${resref.toLowerCase()}`;
}

async function collectResources(session: ModuleSession) {
  const module = getSceneController().module;
  if (!module || module.area.git !== session.payload.git) throw new Error("Wait for the scene to finish loading.");
  const { area } = module;
  const RT = KotOR.ResourceTypes;
  const { ifoResref, areResref, gitResref } = session.data;
  const edits = new Map<string, Resource>();
  const set = (resref: string, type: number, buffer: Uint8Array, part: Resource["part"] = "main") => {
    if (!/^[a-z0-9_]{1,16}$/i.test(resref)) throw new Error(`Invalid archive resource name "${resref}".`);
    edits.set(resourceKey(resref, type), { resref, type, buffer, part });
  };
  set(ifoResref, RT.ifo, module.ifo.getExportBuffer());
  set(areResref, RT.are, area.are.getExportBuffer());
  set(gitResref, RT.git, area.git.getExportBuffer());
  for (const { resref, type, gff } of session.editedResources.values()) {
    const dialogue = session.payload.dialogueArchive?.hasResource(resref, type);
    set(resref, type, gff.getExportBuffer(), dialogue ? "dialogue" : "companion");
  }

  const layout = area.layout;
  if (layout) {
    const originalNames = layout.rooms.map(room => room.name.toLowerCase());
    const rooms = area.rooms.slice();
    const retained = new Set(rooms.map(room => room.roomName));
    const editedRooms = rooms.map(room => ({ name: room.roomName, position: room.position.clone() }));
    const ordered = [
      ...layout.rooms.flatMap(entry => {
        const name = entry.name.toLowerCase();
        const room = editedRooms.find(candidate => candidate.name === name);
        if (room) return [room];
        return area.originalRoomNames.has(name) ? [] : [entry];
      }),
      ...editedRooms.filter(room => !originalNames.includes(room.name)),
    ];
    const names = ordered.map(room => room.name.toLowerCase());
    const topologyChanged = names.length !== originalNames.length ||
      names.some((name, i) => name !== originalNames[i]);
    const layoutChanged = topologyChanged || ordered.some((room, i) => !room.position.equals(layout.rooms[i].position));
    if (layoutChanged) {
      if (!area.rooms.length) throw new Error("An area needs at least one room.");
      const output = Object.assign(new KotOR.LYTObject(), layout, {
        rooms: ordered,
        doorhooks: layout.doorhooks.filter(hook => retained.has(hook.room.toLowerCase())).map(hook => {
          const old = layout.rooms.find(room => room.name.toLowerCase() === hook.room.toLowerCase());
          const room = ordered.find(room => room.name.toLowerCase() === hook.room.toLowerCase());
          const position = hook.position.clone();
          if (old && room) position.add(room.position).sub(old.position);
          return { ...hook, position };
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
        for (const room of rooms) {
          if (!room.walkmesh) continue;
          const source = await KotOR.ResourceLoader.loadResource(RT.wok, room.roomName);
          const buffer = source.slice();
          const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
          const { edgesCount, offsetToEdges } = room.walkmesh.header;
          const hadRoom = originalNames.includes(room.roomName);
          for (let edge = 0; edge < edgesCount; edge++) {
            const offset = offsetToEdges + edge * 8 + 4;
            const to = view.getInt32(offset, true);
            view.setInt32(offset, hadRoom && to >= 0 ? names.indexOf(originalNames[to]) : -1, true);
          }
          set(room.roomName, RT.wok, buffer);
        }
      }
    }
  }

  const resources = new Map<string, Resource>();
  for (const [index, archive] of module.archives.entries()) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const { resRef, resType } of entries) {
      const key = resourceKey(resRef, resType);
      if (resources.has(key) || edits.has(key)) continue;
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

export async function exportModule(format: "loose" | "mod" | "rim") {
  const session = ModuleSession.current;
  if (!session) return;
  const name = session.data.name;
  if (!/^[a-z0-9_]{1,16}$/i.test(name)) throw new Error("The module filename must be a valid KotOR resource name.");
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Choose module output directory" });
  if (!directory || ModuleSession.current !== session) return;
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  const revision = session.revision;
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
  const existing = await Promise.all([...files.keys()].map(async file => await fileExists(file, target) ? file : undefined));
  const replacing = existing.filter(Boolean);
  if (replacing.length) {
    const preview = replacing.slice(0, 8);
    const remaining = replacing.length - preview.length;
    if (remaining) preview.push(`…and ${remaining} more`);
    if (!window.confirm(`Replace ${replacing.length} existing file(s)?\n\n${preview.join("\n")}`)) return;
  }
  for (const [file, buffer] of files) await writeFile(file, buffer, target);
  session.savedRevision = revision;
  return true;
}
