import { Vector3 } from "three";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import * as KotOR from "@/apps/forge/KotOR";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { ForgeCamera } from "@/apps/forge/module-editor/ForgeCamera";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { readModuleComponents } from "@/apps/forge/module/RealModuleLoader";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { getSceneController } from "./sceneController";
import { GroupType } from "@/apps/forge/UI3DRenderer";

export function sceneObject(type: string, index: number) {
  const session = ModuleSession.current;
  const area = getSceneController().module?.area;
  if (!session || area?.git !== session.payload.git) return undefined;
  return (area[type + "s" as keyof ForgeArea] as ForgeGameObject[] | undefined)?.[index];
}

export function rotationAxes(object: ForgeGameObject): string[] {
  const struct = object.sourceStruct;
  if (object instanceof ForgeCamera) return ["x", "z"];
  if (object instanceof ForgeTrigger || object instanceof ForgeEncounter) return [];
  if (struct?.hasField("Bearing") || struct?.hasField("YOrientation")) return ["z"];
  return [];
}

export function syncSceneTransform(object: ForgeGameObject, position: boolean, rotation: boolean) {
  const struct = object.sourceStruct;
  if (!struct) return;
  if (object instanceof ForgeRoom) {
    object.area.invalidateWalkmeshCache();
  } else {
    const set = (label: string, value: number) => struct.getFieldByLabel(label)?.setValue(value);
    if (position) {
      struct.getFieldByLabel("Position")?.setVector(object.position);
      for (const axis of ["x", "y", "z"] as const) {
        set(axis.toUpperCase(), object.position[axis]);
        set(axis.toUpperCase() + "Position", object.position[axis]);
      }
    }
    if (rotation) {
      if (object instanceof ForgeCamera) {
        // GIT camera orientation stores camera yaw in the X/W plane and pitch separately.
        const yaw = object.rotation.z;
        struct.getFieldByLabel("Orientation").setOrientation({
          x: -Math.cos(yaw / 2), y: 0, z: 0, w: -Math.sin(yaw / 2),
        });
      }
      set("Pitch", object.rotation.x * 180 / Math.PI);
      set("Bearing", object.rotation.z);
      if (struct.hasField("YOrientation")) {
        const creature = object.templateResType === KotOR.ResourceTypes.utc;
        const angle = object.rotation.z;
        set("XOrientation", creature ? Math.cos(angle) : -Math.sin(angle));
        set("YOrientation", creature ? -Math.sin(angle) : Math.cos(angle));
      }
    }
  }
  if (object instanceof ForgeCamera && object.perspectiveCamera) {
    object.perspectiveCamera.position.copy(object.position);
    object.perspectiveCamera.position.z += object.height;
    object.perspectiveCamera.quaternion.copy(object.quaternion);
    object.perspectiveCamera.updateMatrixWorld(true);
    object.cameraHelper?.update();
  }
  object.updateBoundingBox();
  object.processEventListener("onTransformEdited", []);
}

export function beginTransformEdit(object: ForgeGameObject, mode: "translate" | "rotate") {
  const session = ModuleSession.current;
  if (!object.sourceStruct || !session || session.payload.git !== object.area.git) return undefined;
  const position = mode === "translate";
  const labels = position
    ? ["Position", "X", "Y", "Z", "XPosition", "YPosition", "ZPosition"]
    : ["Orientation", "Pitch", "Bearing", "XOrientation", "YOrientation"];
  const fields = labels.map(label => object.sourceStruct.getFieldByLabel(label)).filter(Boolean);
  const snapshot = () => {
    const location = object.position.clone();
    const orientation = object.rotation.clone();
    const restoreFields = fields.map(field => {
      if (field.getLabel() === "Position") {
        const { x, y, z } = field.getVector();
        return () => field.setVector({ x, y, z });
      }
      if (field.getLabel() === "Orientation") {
        const { x, y, z, w } = field.getOrientation();
        return () => field.setOrientation({ x, y, z, w });
      }
      const value = field.getValue();
      return () => field.setValue(value);
    });
    return { location, orientation, apply: () => {
      if (position) object.position.copy(location);
      else {
        object.rotation.copy(orientation);
        if (object instanceof ForgeCamera) object.pitch = orientation.x * 180 / Math.PI;
      }
      restoreFields.forEach(restore => restore());
      syncSceneTransform(object, false, false);
    } };
  };
  const before = snapshot();
  return () => {
    if (ModuleSession.current !== session) return;
    if (position ? before.location.equals(object.position) : before.orientation.equals(object.rotation)) {
      before.apply();
      return;
    }
    const after = snapshot();
    session.history.record({
      label: `${position ? "Move" : "Rotate"} ${object.getEditorName()}`,
      undo: before.apply,
      redo: after.apply,
    });
  };
}

export function beginVertexEdit(object: ForgeTrigger | ForgeEncounter, index: number) {
  const session = ModuleSession.current;
  const point = object.sourceStruct?.getFieldByLabel("Geometry")?.childStructs[index];
  if (!point || !session || session.payload.git !== object.area.git || !object.vertices[index]) return undefined;
  const before = object.vertices[index].clone();
  const apply = (position: Vector3) => {
    const helper = object.vertexHelpers[index];
    if (helper) {
      helper.position.copy(position);
      object.updateVertexFromHelper(index, helper);
    } else {
      object.vertices[index].copy(position);
      void object.load();
    }
    point.getFieldByLabel("PointX").setValue(position.x);
    point.getFieldByLabel("PointY").setValue(position.y);
    point.getFieldByLabel("PointZ").setValue(position.z);
    object.updateBoundingBox();
  };
  return () => {
    if (ModuleSession.current !== session) return;
    const after = object.vertexHelpers[index]?.position.clone();
    if (!after || before.equals(after)) return;
    apply(after);
    session.history.record({
      label: `Move vertex ${index + 1} · ${object.getEditorName()}`,
      undo: () => apply(before),
      redo: () => apply(after),
    });
  };
}

export function refreshComponents(session: ModuleSession) {
  session.data.components = readModuleComponents(session.payload.are, session.payload.git);
  useForgeStore.getState().setModuleData({ ...session.data });
}

export function removeSceneObject(object: ForgeGameObject) {
  const session = ModuleSession.current;
  const struct = object.sourceStruct;
  if (object instanceof ForgeRoom && object.area.rooms.length <= 1) return;
  if (!session || !struct || session.payload.git !== object.area.git) return;
  const gff = object instanceof ForgeRoom ? object.area.are : object.area.git;
  const list = gff.RootNode.getFields().find(field => field.childStructs.includes(struct));
  if (!list) return;
  const index = list.childStructs.indexOf(struct);
  const remove = () => detachSceneObject(session, object, list);
  const restore = () => attachSceneObject(session, object, list, index);
  remove();
  session.history.record({ label: `Remove ${object.getEditorName()}`, undo: restore, redo: remove });
}

function detachSceneObject(session: ModuleSession, object: ForgeGameObject, list: KotOR.GFFField) {
  const controller = getSceneController();
  if (controller.selectedGameObject === object) controller.selectGameObject(undefined);
  object.area.detachObject(object);
  if (object instanceof ForgeCamera) object.cameraHelper?.removeFromParent();
  list.removeChildStruct(object.sourceStruct);
  useForgeStore.getState().setSelection(null);
  refreshComponents(session);
}

function attachSceneObject(session: ModuleSession, object: ForgeGameObject, list: KotOR.GFFField, index: number) {
  list.childStructs.splice(index, 0, object.sourceStruct);
  object.area.attachObject(object, index);
  if (object instanceof ForgeCamera && object.cameraHelper) {
    object.context.addObjectToGroup(object.cameraHelper, GroupType.CAMERA);
  }
  refreshComponents(session);
  getSceneController().selectGameObject(object);
}

const placements = {
  room: [GroupType.ROOMS, "Rooms", KotOR.ResourceTypes.wok],
  creature: [GroupType.CREATURE, "Creature List", KotOR.ResourceTypes.utc],
  placeable: [GroupType.PLACEABLE, "Placeable List", KotOR.ResourceTypes.utp],
  door: [GroupType.DOOR, "Door List", KotOR.ResourceTypes.utd],
  waypoint: [GroupType.WAYPOINT, "WaypointList", KotOR.ResourceTypes.utw],
  sound: [GroupType.SOUND, "SoundList", KotOR.ResourceTypes.uts],
  trigger: [GroupType.TRIGGER, "TriggerList", KotOR.ResourceTypes.utt],
  encounter: [GroupType.ENCOUNTER, "Encounter List", KotOR.ResourceTypes.ute],
  store: [GroupType.STORE, "StoreList", KotOR.ResourceTypes.utm],
} as const;

export type PlacementType = keyof typeof placements;

export function placementChoices(type: PlacementType) {
  const resourceType = placements[type][2];
  const names = new Set<string>();
  for (const key of KotOR.KEYManager.Key?.keys ?? []) {
    if (key.resType === resourceType) names.add(key.resRef);
  }
  for (const archive of getSceneController().module?.archives ?? []) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const entry of entries) if (entry.resType === resourceType) names.add(entry.resRef);
  }
  return [...names].sort();
}

export async function addSceneObject(type: PlacementType, resref: string) {
  const session = ModuleSession.current;
  const controller = getSceneController();
  const area = controller.module?.area;
  if (!session || !area || area.git !== session.payload.git) throw new Error("Open a module first.");
  resref = resref.trim().toLowerCase();
  if (!/^[a-z0-9_]{1,16}$/.test(resref)) throw new Error("Enter a valid resource name.");
  const [group, label, resourceType] = placements[type];
  let object: ForgeGameObject;
  let struct: KotOR.GFFStruct;
  if (type === "room") {
    if (!area.layout) throw new Error("This module has no room layout.");
    if (area.rooms.some(room => room.roomName === resref)) throw new Error("That room is already in the area.");
    object = new ForgeRoom(resref);
    struct = new KotOR.GFFStruct(3);
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, "RoomName", resref));
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.INT, "EnvAudio", 0));
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, "AmbientScale", 1));
  } else {
    const instance = ForgeArea.objectInstanceFromGroupType(group) as ForgeGameObject & {
      getGITInstance(): KotOR.GFFStruct;
    };
    instance.setTemplateResRef(resref, resourceType);
    object = instance;
    if (object instanceof ForgeTrigger || object instanceof ForgeEncounter) {
      object.vertices = [new Vector3(-1, -1, 0), new Vector3(1, -1, 0), new Vector3(1, 1, 0), new Vector3(-1, 1, 0)];
    }
    struct = instance.getGITInstance();
    // The game's GIT stores these positions under the long labels.
    if (type === "sound") {
      for (const axis of ["X", "Y", "Z"]) struct.getFieldByLabel(axis)?.setLabel(axis + "Position");
    }
  }
  object.sourceStruct = struct;
  object.setArea(area);
  object.setContext(controller.ui3DRenderer);
  const ifo = session.payload.ifo as KotOR.GFFObject;
  const entry = new Vector3(...(["X", "Y", "Z"] as const).map(axis =>
    Number(ifo.RootNode.getFieldByLabel(`Mod_Entry_${axis}`)?.getValue()) || 0
  ) as [number, number, number]);
  const origin = controller.selectedGameObject?.position ?? (type === "room" ? area.rooms[0]?.position : entry);
  if (origin) object.position.copy(origin);
  if (type === "room") object.position.x += 10;
  if (!(object instanceof ForgeRoom)) {
    const edited = session.editedResources.get(resourceKey(resref, resourceType));
    if (edited) {
      object.blueprint = edited.gff;
      object.loadFromBlueprint();
      object.templateResRef = resref;
    } else {
      await object.loadBlueprint();
    }
    if (!object.blueprint.RootNode.getFields().length) throw new Error(`Template "${resref}" could not be loaded.`);
  }
  if (type === "door" || type === "waypoint") {
    const tag = object.blueprint.RootNode.getFieldByLabel("Tag")?.getValue();
    if (tag) struct.getFieldByLabel("Tag")?.setValue(tag);
  }
  await object.load();
  if (object instanceof ForgeRoom && (!object.model || !object.walkmesh)) {
    throw new Error("The room requires an MDL, MDX and WOK.");
  }
  if (ModuleSession.current !== session || controller.module?.area !== area) return;
  const root = (type === "room" ? area.are : area.git).RootNode;
  const list = root.getFieldByLabel(label) ?? root.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, label));
  const index = list.childStructs.length;
  const attach = () => attachSceneObject(session, object, list, index);
  syncSceneTransform(object, true, !!rotationAxes(object).length);
  attach();
  session.history.record({
    label: `Add ${object.getEditorName()}`,
    undo: () => detachSceneObject(session, object, list),
    redo: attach,
  });
}

export function updateSceneLighting(are: KotOR.GFFObject) {
  const controller = getSceneController();
  if (controller.module?.area.are !== are) return;
  const root = are.RootNode;
  const night = root.getFieldByLabel("IsNight")?.getValue();
  const bgr = root.getFieldByLabel(night ? "MoonAmbientColor" : "SunAmbientColor")?.getValue();
  if (bgr !== undefined) controller.ui3DRenderer.globalLight?.color.setHex(
    ((bgr & 255) << 16) | (bgr & 0xff00) | ((bgr >>> 16) & 255)
  );
}

const templateReloads = new WeakMap<ForgeGameObject, Promise<void>>();

export function updateSceneTemplate(object: ForgeGameObject) {
  const session = ModuleSession.current;
  if (!session || object.area.git !== session.payload.git) return;
  const { templateResRef: resref, templateResType: type, blueprint: gff, area } = object;
  session.editedResources.set(resourceKey(resref, type), { resref, type, gff });
  session.revision++;
  const peers = Object.values(area).filter(Array.isArray).flat().filter(
    (candidate): candidate is ForgeGameObject => candidate?.sourceStruct &&
      candidate.templateResRef === resref && candidate.templateResType === type
  );
  for (const peer of peers) {
    peer.blueprint = gff;
    const reload = (templateReloads.get(peer) ?? Promise.resolve()).then(async () => {
      if (ModuleSession.current !== session || !peer.container.parent) return;
      peer.loadFromBlueprint();
      peer.templateResRef = resref;
      if (peer instanceof ForgeTrigger || peer instanceof ForgeEncounter) {
        peer.showVertexHelpers(false);
      } else {
        await peer.load();
      }
      peer.updateBoundingBox();
    }).catch(error => console.warn("Forge could not refresh the template preview", error));
    templateReloads.set(peer, reload);
  }
}
