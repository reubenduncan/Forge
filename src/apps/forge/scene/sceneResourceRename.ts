import { readIndexedProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { readModuleAsset } from "@/apps/forge/module/moduleAssets";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import * as KotOR from "@/apps/forge/KotOR";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { ForgeStore } from "@/apps/forge/module-editor/ForgeStore";
import { CacheScope } from "@/enums/resource/CacheScope";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { refreshComponents } from "./sceneEditing";
import { getSceneController } from "./sceneController";

export function sceneResourceField(object: ForgeGameObject) {
  const label = object instanceof ForgeRoom ? "RoomName" : object instanceof ForgeStore ? "ResRef" : "TemplateResRef";
  return object.sourceStruct?.getFieldByLabel(label);
}

export async function renameSceneResource(object: ForgeGameObject, input: string) {
  const session = ModuleSession.current;
  const module = getSceneController().module;
  const field = sceneResourceField(object);
  if (!session || !module || module.area.git !== session.payload.git || !field) {
    throw new Error("This object has no editable resource reference.");
  }
  const previous = String(field.getValue() ?? "").toLowerCase();
  const next = input.trim().toLowerCase();
  if (!/^[a-z0-9_]{1,16}$/.test(next)) throw new Error("Use 1–16 letters, digits, or underscores.");
  if (previous === next) return;

  const rt = KotOR.ResourceTypes;
  const room = object instanceof ForgeRoom ? object : undefined;
  const types = room ? [rt.mdl, rt.mdx, rt.wok] : [object.templateResType as number];
  const peers: ForgeGameObject[] = room ? [room] : Object.values(module.area).filter(Array.isArray).flat().filter(
    (candidate): candidate is ForgeGameObject => candidate?.sourceStruct &&
      candidate.templateResType === object.templateResType &&
      sceneResourceField(candidate)?.getValue()?.toLowerCase() === previous
  );
  if (!peers.includes(object)) throw new Error("The object is no longer in this scene.");
  if (room && module.area.rooms.some(candidate => candidate !== room && candidate.roomName.toLowerCase() === next)) {
    throw new Error(`A room already uses "${next}".`);
  }

  const originalKey = resourceKey(previous, types[0]);
  for (const type of types) {
    const key = resourceKey(next, type);
    if (session.editedResources.has(key) || module.archives.some(archive => archive.hasResource(next, type))) {
      throw new Error(`A resource already uses "${next}" with this file type.`);
    }
    if (!session.retiredResources.has(key)) {
      const existing = await KotOR.ResourceLoader.loadResource(type, next).catch((): undefined => undefined);
      if (existing?.length) throw new Error(`A game resource already uses "${next}" with this file type.`);
    }
  }

  const oldAssets = room?.geometryAssets;
  const assets = new Map<number, Uint8Array>();
  let blueprint = session.editedResources.get(originalKey)?.gff ?? object.blueprint;
  if (room) {
    for (const type of types) {
      const bytes = oldAssets.get(type) ?? (type === rt.wok ? room.walkmeshSource : undefined) ??
        await KotOR.ResourceLoader.loadResource(type, previous);
      if (!bytes?.length) throw new Error(`The room is missing its ${rt.getKeyByValue(type)} resource.`);
      assets.set(type, bytes);
    }
  } else if (!blueprint?.RootNode.getFields().length) {
    const bytes = await KotOR.ResourceLoader.loadResource(types[0], previous);
    blueprint = new KotOR.GFFObject(bytes);
  }
  if (ModuleSession.current !== session || getSceneController().module !== module ||
      !peers.every(peer => peer.container.parent && sceneResourceField(peer)?.getValue()?.toLowerCase() === previous)) {
    throw new Error("The scene changed before the rename could finish.");
  }

  const update = (from: string, to: string, restoreRoomAssets = false) => {
    for (const type of types) {
      session.retiredResources.add(resourceKey(from, type));
      session.retiredResources.delete(resourceKey(to, type));
    }
    if (room) {
      room.setRoomName(to);
      room.geometryAssets = restoreRoomAssets ? oldAssets : assets;
      for (const [type, bytes] of assets) KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, to, bytes);
      field.setValue(to);
    } else {
      const sourceKey = resourceKey(from, types[0]);
      blueprint = session.editedResources.get(sourceKey)?.gff ?? blueprint;
      session.editedResources.delete(sourceKey);
      for (const label of ["TemplateResRef", "ResRef"]) {
        const identity = blueprint.RootNode.getFieldByLabel(label);
        if (identity && [KotOR.GFFDataType.RESREF, KotOR.GFFDataType.CEXOSTRING].includes(identity.getType())) {
          identity.setValue(to);
        }
      }
      session.editedResources.set(resourceKey(to, types[0]), { resref: to, type: types[0], gff: blueprint });
      for (const peer of peers) {
        sceneResourceField(peer).setValue(to);
        peer.templateResRef = to;
        peer.blueprint = blueprint;
        if (peer instanceof ForgeStore) peer.resref = to;
      }
    }
    refreshComponents(session);
    const store = useForgeStore.getState();
    const selection = store.selection;
    const component = session.data.components.find(component => component.id === selection?.id);
    if (component && selection.label !== component.label) {
      store.setSelection({ ...selection, label: component.label });
    }
  };

  update(previous, next);
  session.history.record({
    label: `Rename ${previous} to ${next}`,
    undo: () => update(next, previous, true),
    redo: () => update(previous, next),
  });
}

const templateAssignments = new WeakMap<ForgeGameObject, Promise<void>>();

/** Replace an instance's template reference while retaining its placement. */
export async function assignSceneTemplate(object: ForgeGameObject, resref: string) {
  const session = ModuleSession.current;
  const field = sceneResourceField(object);
  if (!session || !field || object instanceof ForgeRoom || object.area.git !== session.payload.git) {
    throw new Error("This object has no replaceable template.");
  }
  const previous = String(field.getValue());
  if (previous === resref) return;
  const previousBlueprint = object.blueprint;
  const type = object.templateResType as number;
  const bytes = await readModuleAsset(resref, type).catch(() => readIndexedProjectAsset(resref, type, session.data.name));
  const blueprint = new KotOR.GFFObject(bytes);
  if (!blueprint.RootNode.getFields().length) throw new Error("The selected template is empty.");
  if (ModuleSession.current !== session || !object.container.parent) throw new Error("The scene changed while loading the template.");

  const apply = (name: string, gff: KotOR.GFFObject) => {
    if (ModuleSession.current !== session) return;
    const position = object.position.clone();
    const orientation = object.quaternion.clone();
    field.setValue(name);
    object.blueprint = gff;
    object.loadFromBlueprint();
    object.templateResRef = name;
    if (object instanceof ForgeStore) object.resref = name;
    object.position.copy(position);
    object.quaternion.copy(orientation);
    if (object instanceof ForgeTrigger || object instanceof ForgeEncounter) {
      object.showVertexHelpers(useForgeStore.getState().footprintGeometryEdit?.uuid === object.uuid);
    }
    else {
      const reload = (templateAssignments.get(object) ?? Promise.resolve()).then(async () => {
        if (ModuleSession.current !== session || object.templateResRef !== name) return;
        object.loadFromBlueprint();
        object.templateResRef = name;
        await object.load();
        object.updateBoundingBox();
      }).catch(error => console.warn(error));
      templateAssignments.set(object, reload);
    }
    refreshComponents(session);
    getSceneController().selectGameObject(object);
  };
  apply(resref, blueprint);
  session.history.record({ label: `Change template to ${resref}`, undo: () => apply(previous, previousBlueprint),
    redo: () => apply(resref, blueprint) });
}
