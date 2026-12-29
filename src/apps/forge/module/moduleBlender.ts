import * as path from "path";
import { Vector3 } from "three";
import * as KotOR from "@/apps/forge/KotOR";
import { collectModelAssets, fetchTextureBuffer } from "@/apps/forge/helpers/AssetExtraction";
import { deleteProjectEntry, listProjectDirectory, readProjectFile, removeProjectFile, writeJson, writeProjectFile } from "@/apps/forge/project/projectDisk";
import { ProjectSession, readModuleDocument, validResref } from "@/apps/forge/project/projectData";
import { saveProjectScene, writeBlenderRoomBatch } from "@/apps/forge/project/projectWorkflow";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { GroupType } from "@/apps/forge/UI3DRenderer";
import { beginTransformEdit, syncSceneTransform } from "@/apps/forge/scene/sceneEditing";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { ModuleSession } from "./ModuleSession";
import { preserveRoomTransitions, translateWalkmesh } from "./roomConnections";
import { blenderModuleScript } from "./blenderModuleScript";

const geometry = ["mdl", "mdx", "wok"] as const;
function hasModelBuffers(mdl: Uint8Array, mdx: Uint8Array) {
  return mdl.length >= 12 && (mdx.length > 0 ||
    new DataView(mdl.buffer, mdl.byteOffset, mdl.byteLength).getUint32(8, true) === 0);
}

const decoder = new TextDecoder();
const moduleQueue = new WeakMap<ModuleSession, Promise<number>>();

function workspace(project: ProjectSession, session: ModuleSession) {
  if (project.target.type !== "electron" || !validResref(session.data.name)) throw new Error("Use a desktop project to edit a module in Blender.");
  return project.settings.moduleAssetLayout === "type"
    ? `models/blender/${session.data.name}`
    : `modules/${session.data.name}/blender`;
}

function scene(project: ProjectSession, session: ModuleSession) {
  const area = getSceneController().module?.area;
  if (!area || area.git !== session.payload.git || ProjectSession.current !== project || ModuleSession.current !== session) {
    throw new Error("Wait for the active scene to finish loading.");
  }
  return area;
}

export async function openModuleInBlender(focus?: ForgeRoom) {
  const project = ProjectSession.current;
  const session = ModuleSession.current;
  if (!project || !session || !window.electron?.openForgeRoomInBlender) throw new Error("Open a desktop project module first.");
  const area = scene(project, session);
  if (!area.rooms.length) throw new Error("Place at least one room in the module first.");
  if (session.data.memoryScene && !(await saveProjectScene())) return;
  const folder = workspace(project, session);
  const rt = KotOR.ResourceTypes;
  const knownTextures = new Set<string>();
  const visited = new Set<string>();
  const rooms = [];
  for (const room of area.rooms) {
    const name = room.roomName;
    if (!validResref(name)) throw new Error("Invalid room model name.");
    const buffers = await Promise.all(geometry.map(async ext => {
      const data = ext === "wok" && room.walkmeshSource || room.geometryAssets.get(rt[ext])
        || await KotOR.ResourceLoader.loadResource(rt[ext], name);
      if (!data || (ext !== "mdx" && !data.length)) throw new Error(`Missing ${name}.${ext}.`);
      await writeProjectFile(project.target, `${folder}/rooms/${name}/${name}.${ext}`, data);
      return data;
    }));
    if (!hasModelBuffers(buffers[0], buffers[1])) throw new Error(`Incomplete MDL/MDX for ${name}.`);
    await collectModelAssets(name, visited, new Set(), knownTextures, buffers[0], buffers[1]);
    rooms.push({ name, position: room.position.toArray(), origin: room.walkmeshOrigin.toArray() });
  }
  for (const name of knownTextures) {
    if (!validResref(name)) continue;
    const texture = await fetchTextureBuffer(name);
    if (!texture) continue;
    await writeProjectFile(project.target, `${folder}/textures/${texture.filename}`, texture.buffer);
    if (texture.txi) await writeProjectFile(project.target, `${folder}/textures/${name}.txi`, texture.txi);
  }
  scene(project, session);
  await writeJson(project.target, `${folder}/module.json`, {
    name: session.data.name, tsl: KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL, rooms, focus: focus?.roomName,
  });
  await writeProjectFile(project.target, `${folder}/forge_module.py`, new TextEncoder().encode(blenderModuleScript));
  await removeProjectFile(project.target, `${folder}/error.txt`);
  if (project.target.type === "electron") {
    await window.electron.openForgeRoomInBlender(path.join(project.target.path, folder, "forge_module.py"), `${session.data.name}.blend`);
  }
}

function coordinates(value: unknown): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(number => typeof number === "number" && Number.isFinite(number))) {
    throw new Error("Invalid room position in the Blender export.");
  }
  return [value[0], value[1], value[2]];
}

export function applyModuleBlenderExports(project: ProjectSession, session: ModuleSession) {
  const pending = moduleQueue.get(session);
  if (pending) return pending;
  const task = readExports(project, session).finally(() => moduleQueue.delete(session));
  moduleQueue.set(session, task);
  return task;
}

async function readExports(project: ProjectSession, session: ModuleSession) {
  const area = scene(project, session);
  const folder = workspace(project, session);
  const files = await listProjectDirectory(project.target, folder);
  if (files.some(file => file.name === "error.txt" && !file.directory)) {
    throw new Error(`Blender could not prepare the module. ${decoder.decode(await readProjectFile(project.target, `${folder}/error.txt`))}`);
  }
  const output = `${folder}/export`;
  const markers = (await listProjectDirectory(project.target, output))
    .filter(entry => !entry.directory && /^\d+-[a-f0-9]{32}\.json$/.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  let total = 0;
  for (const marker of markers) {
    const version = marker.name.slice(0, -5);
    const entries = JSON.parse(decoder.decode(await readProjectFile(project.target, `${output}/${marker.name}`)));
    if (!Array.isArray(entries) || !entries.length) throw new Error("The Blender export has no rooms.");
    const rt = KotOR.ResourceTypes;
    const saved = await readModuleDocument(project, session.data.name);
    const names = new Set<string>();
    const changes = [];
    for (const entry of entries) {
      if (!validResref(entry?.name) || names.has(entry.name)) throw new Error("Invalid or duplicate Blender model name.");
      const room = area.rooms.find(room => room.roomName === entry.name);
      if (!room) throw new Error(`The room ${entry.name} is no longer in the scene.`);
      names.add(entry.name);
      const previous = new Vector3(...coordinates(entry.previousPosition));
      const position = new Vector3(...coordinates(entry.position));
      const origin = new Vector3(...coordinates(entry.origin));
      const moved = position.distanceToSquared(previous) > 1e-8;
      if (moved && room.position.distanceToSquared(previous) > 1e-8 && room.position.distanceToSquared(position) > 1e-8) {
        throw new Error(`${entry.name} moved in Forge and Blender. Reopen the module exchange before exporting its placement again.`);
      }
      if (origin.distanceToSquared(room.walkmeshOrigin) > 1e-8) {
        throw new Error(`The walkmesh origin of ${entry.name} changed. Reopen the module in Blender.`);
      }
      const base = `${output}/${version}/${entry.name}/${entry.name}`;
      const [mdl, mdx, wok, blend] = await Promise.all(["mdl", "mdx", "wok", "blend"].map(ext =>
        readProjectFile(project.target, `${base}.${ext}`)));
      if (!hasModelBuffers(mdl, mdx) || !wok.length || !blend.length) throw new Error(`Incomplete Blender export for ${entry.name}.`);
      KotOR.OdysseyModel.FromBuffers(mdl, mdx);
      const mesh = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(wok));
      if (!mesh.walkableFaces.length && room.walkmesh?.walkableFaces.length) throw new Error(`${entry.name}.wok has no walkable faces.`);
      const transitions = preserveRoomTransitions(room, mesh, wok);
      const assets = new Map<number, Uint8Array>([[rt.mdl, mdl], [rt.mdx, mdx], [rt.wok, transitions.output]]);
      const savedPosition = saved.layout?.rooms.find(room => room.name.toLowerCase() === entry.name)?.position;
      const diskAssets = new Map(assets);
      if (savedPosition) {
        const delta = new Vector3(savedPosition.x, savedPosition.y, savedPosition.z).sub(origin);
        if (delta.lengthSq() > 1e-12) {
          const diskWok = transitions.output.slice();
          translateWalkmesh(new DataView(diskWok.buffer, diskWok.byteOffset, diskWok.byteLength), mesh.header, delta);
          diskAssets.set(rt.wok, diskWok);
        }
      }
      changes.push({ name: entry.name, room, position, moved, blend, preserved: transitions.allPreserved, assets, diskAssets });
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    }
    scene(project, session);
    await writeBlenderRoomBatch(project, session, changes.map(({ name, blend, diskAssets }) => ({ name, blend, assets: diskAssets })));
    scene(project, session);
    for (const { room, position, moved, assets, preserved } of changes) {
      if (moved) {
        const finish = beginTransformEdit(room, "translate");
        room.position.copy(position);
        syncSceneTransform(room, true, false);
        finish?.();
      }
      room.geometryAssets = assets;
      room.editedGeometry ||= !preserved;
      session.revision++;
      await room.load(false);
      room.model.name = room.roomName;
      if (!room.container.parent) area.context.addObjectToGroup(room.container, GroupType.ROOMS);
    }
    area.invalidateWalkmeshCache();
    area.context.sceneGraphManager.rebuild();
    area.context.render();
    getSceneController().processEventListener("onScenePropertiesChanged");
    useForgeStore.getState().setModuleData({ ...session.data });
    await removeProjectFile(project.target, `${output}/${marker.name}`);
    await deleteProjectEntry(project.target, `${output}/${version}`).catch(error => console.warn("Could not clean up the Blender export", error));
    total += changes.length;
  }
  return total;
}
