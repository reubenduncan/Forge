import { saveGlobalAsset } from "@/apps/forge/project/projectWorkflow";
import { ProjectSession, findResourceFile } from "@/apps/forge/project/projectData";
import { ForgeCreature } from "@/apps/forge/module-editor/ForgeCreature";
import { ForgeDoor } from "@/apps/forge/module-editor/ForgeDoor";
import { CacheScope } from "@/enums/resource/CacheScope";
import { findOverrideRoomAssets, stockRoomOrigin } from "@/apps/forge/module/roomAssets";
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
    for (const axis of ["x", "y", "z"] as const) {
      const label = axis.toUpperCase();
      const field = object instanceof ForgeEncounter ? point.getFieldByLabel(label) : undefined;
      (field ?? point.getFieldByLabel("Point" + label)).setValue(position[axis]);
    }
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
  camera: [GroupType.CAMERA, "CameraList", 0],
  item: [GroupType.ITEM, "List", KotOR.ResourceTypes.uti],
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

export function createDefaultTemplate(type: PlacementType, resref: string, existing?: ForgeGameObject) {
  if (type === "room" || type === "camera") throw new Error("This object has no template resource.");
  const object = existing ?? ForgeArea.objectInstanceFromGroupType(placements[type][0]);
  if (object instanceof ForgeCreature) object.hitPoints = object.currentHitPoints = object.maxHitPoints = 10;
  if (object instanceof ForgeDoor) {
    const models = new Set(KotOR.KEYManager.Key?.keys.filter(key => key.resType === KotOR.ResourceTypes.mdl)
      .map(key => key.resRef.toLowerCase()));
    const rows = KotOR.TwoDAManager.datatables.get("genericdoors")?.rows ?? {};
    const row = Object.entries(rows as Record<string, { modelname: string }>).find(([id, data]) =>
      Number(id) <= 255 && models.has(String(data.modelname).toLowerCase()));
    if (row) object.genericType = Number(row[0]);
  }
  object.setTemplateResRef(resref, placements[type][2]);
  const gff = (object as ForgeGameObject & { exportToBlueprint(): KotOR.GFFObject }).exportToBlueprint();
  gff.RootNode.getFieldByLabel("Tag")?.setValue(resref);
  for (const label of ["TemplateResRef", "ResRef"]) {
    const field = gff.RootNode.getFieldByLabel(label);
    if (field && [KotOR.GFFDataType.RESREF, KotOR.GFFDataType.CEXOSTRING].includes(field.getType())) field.setValue(resref);
  }
  const name = ["FirstName", "LocName", "LocalizedName"].map(label => gff.RootNode.getFieldByLabel(label)).find(Boolean);
  name?.getCExoLocString()?.addSubString(`New ${type}`, 0);
  return { type: placements[type][2], gff };
}

export async function duplicateSceneObject(source: ForgeGameObject) {
  const session = ModuleSession.current;
  const controller = getSceneController();
  const area = source.area;
  const room = source instanceof ForgeRoom ? source : undefined;
  const root = (room ? area.are : area.git).RootNode;
  const list = root.getFields().find(field => field.childStructs.includes(source.sourceStruct));
  const placement = Object.values(placements).find(([, label]) => label === list?.getLabel());
  if (!session || area !== controller.module?.area || area.git !== session.payload.git || !placement || !source.sourceStruct) {
    throw new Error("This object is no longer in the scene.");
  }

  const copy = new KotOR.GFFObject();
  copy.FileType = room ? "ARE " : "GIT ";
  copy.RootNode = source.sourceStruct;
  const instance = new KotOR.GFFObject(copy.getExportBuffer()).RootNode;
  const roomName = "room_" + crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  const object = room ? new ForgeRoom(roomName) : ForgeArea.objectInstanceFromGroupType(placement[0]);
  if (!object) throw new Error("This object type cannot be duplicated.");
  object.sourceStruct = instance;
  object.setArea(area);
  object.setContext(source.context);

  if (room && object instanceof ForgeRoom) {
    const rt = KotOR.ResourceTypes;
    for (const type of [rt.mdl, rt.mdx, rt.wok]) {
      const bytes = room.geometryAssets.get(type) ?? (type === rt.wok ? room.walkmeshSource : undefined) ??
        await KotOR.ResourceLoader.loadResource(type, room.roomName);
      if (!bytes?.length) throw new Error("The room requires an MDL, MDX and WOK.");
      object.geometryAssets.set(type, bytes);
    }
    if (ModuleSession.current !== session) return;
    for (const [type, bytes] of object.geometryAssets) KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, roomName, bytes);
    instance.getFieldByLabel("RoomName").setValue(roomName);
    object.walkmeshOrigin.copy(room.walkmeshOrigin);
    object.ambientScale = room.ambientScale;
    object.envAudio = room.envAudio;
    object.editedGeometry = true;
  } else {
    object.setGITInstance(instance);
    if (source.templateResRef) {
      object.blueprint = session.editedResources.get(resourceKey(source.templateResRef, placement[2]))?.gff ?? source.blueprint;
      object.loadFromBlueprint();
      object.templateResRef = source.templateResRef;
    }
  }

  object.position.copy(source.position);
  object.position.x += Math.max(1, source.box.getSize(new Vector3()).x) + 0.5;
  await (object instanceof ForgeRoom ? object.load(false) : object.load());
  if (ModuleSession.current !== session || area !== controller.module?.area ||
      !list.childStructs.includes(source.sourceStruct)) {
    if (object instanceof ForgeCamera) object.cameraHelper?.removeFromParent();
    return;
  }
  if (object instanceof ForgeRoom && (!object.model || !object.walkmesh)) {
    throw new Error("The duplicate room could not be loaded.");
  }
  if (object instanceof ForgeCamera) {
    object.cameraID = area.getNextCameraId();
    instance.getFieldByLabel("CameraID").setValue(object.cameraID);
  }
  object.quaternion.copy(source.quaternion);
  // The source instance already contains the saved orientation.
  syncSceneTransform(object, true, false);
  const index = list.childStructs.length;
  const attach = () => attachSceneObject(session, object, list, index);
  const detach = () => detachSceneObject(session, object, list);
  attach();
  session.history.record({ label: `Duplicate ${source.getEditorName()}`, undo: detach, redo: attach });
}

export async function placementChoices(type: PlacementType) {
  const resourceType = placements[type][2];
  const names = new Set<string>();
  for (const key of KotOR.KEYManager.Key?.keys ?? []) {
    if (key.resType === resourceType) names.add(key.resRef);
  }
  for (const archive of getSceneController().module?.archives ?? []) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const entry of entries) if (entry.resType === resourceType) names.add(entry.resRef);
  }
  for (const asset of ProjectSession.current?.globalAssets.values() ?? []) {
    if (asset.type === resourceType) names.add(asset.resref);
  }
  if (type === "room") {
    for (const [name, files] of await findOverrideRoomAssets()) {
      if (files.wok) names.add(name);
    }
  }
  return [...names].sort();
}

export async function addSceneObject(type: PlacementType, resref = "", options: {
  position?: Vector3;
  template?: Uint8Array;
  referenceTemplate?: boolean;
  roomAssets?: Map<number, Uint8Array>;
  keepRoomResref?: boolean;
  onPlaced?: (object: ForgeGameObject) => void;
} = {}) {
  const session = ModuleSession.current;
  const controller = getSceneController();
  const area = controller.module?.area;
  if (!session || !area || area.git !== session.payload.git) throw new Error("Open a module first.");
  const sourceRef = resref.trim().toLowerCase();
  const fresh = !sourceRef;
  const privateRef = () => type.slice(0, 5) + "_" + crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  if ((type === "room" || !fresh) && !/^[a-z0-9_]{1,16}$/.test(sourceRef)) {
    throw new Error("Enter a valid resource name.");
  }
  resref = fresh || (options.template && !options.referenceTemplate) ? privateRef() : sourceRef;
  const [group, label, resourceType] = placements[type];
  let object: ForgeGameObject;
  let struct: KotOR.GFFStruct;
  if (type === "room") {
    if (!area.layout) throw new Error("This module has no room layout.");
    if ((!options.roomAssets || options.keepRoomResref) && area.rooms.some(room => room.roomName === resref)) throw new Error("That room is already in the area.");
    object = new ForgeRoom(resref);
    struct = new KotOR.GFFStruct(3);
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, "RoomName", resref));
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.INT, "EnvAudio", 0));
    struct.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, "AmbientScale", 1));
  } else {
    const instance = ForgeArea.objectInstanceFromGroupType(group) as ForgeGameObject & {
      getGITInstance(): KotOR.GFFStruct;
    };
    if (instance instanceof ForgeCamera) instance.cameraID = area.getNextCameraId();
    else instance.setTemplateResRef(resref, resourceType);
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
  const origin = options.position ?? controller.selectedGameObject?.position ?? (type === "room" ? area.rooms[0]?.position : entry);
  if (origin) object.position.copy(origin);
  if (object instanceof ForgeRoom) {
    const sourceOrigin = options.keepRoomResref ? undefined : await stockRoomOrigin(sourceRef);
    if (!options.position && !area.rooms.length) object.position.copy(entry);
    else if (!options.position && area.rooms.length) object.position.x += 10;
    if (sourceOrigin) object.walkmeshOrigin.copy(sourceOrigin);
    if (area.originalRoomNames.has(resref)) object.layoutName = resref;
    if (options.roomAssets) {
      const alias = options.keepRoomResref ? resref : privateRef();
      for (const [type, bytes] of options.roomAssets) KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, alias, bytes);
      object.setRoomName(alias);
      object.geometryAssets = options.roomAssets;
      struct.getFieldByLabel("RoomName").setValue(alias);
    }
  }
  let newTemplate: KotOR.GFFObject | undefined;
  if (!(object instanceof ForgeRoom) && !(object instanceof ForgeCamera)) {
    const edited = session.editedResources.get(resourceKey(resref, resourceType));
    if (fresh) {
      newTemplate = createDefaultTemplate(type, resref, object).gff;
    } else if (options.template) {
      newTemplate = new KotOR.GFFObject(options.template);
    }
    if (newTemplate) {
      for (const label of ["TemplateResRef", "ResRef"]) {
        const field = newTemplate.RootNode.getFieldByLabel(label);
        if (field && [KotOR.GFFDataType.RESREF, KotOR.GFFDataType.CEXOSTRING].includes(field.getType())) {
          field.setValue(resref);
        }
      }
    }
    if (newTemplate || edited) {
      object.blueprint = newTemplate ?? edited.gff;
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
  if (ModuleSession.current !== session || controller.module?.area !== area) return;
  await (object instanceof ForgeRoom ? object.load(!options.roomAssets) : object.load());
  if (object instanceof ForgeRoom && (!object.model || !object.walkmesh)) {
    throw new Error("The room requires an MDL, MDX and WOK.");
  }
  if (ModuleSession.current !== session || controller.module?.area !== area) return;
  if (!options.roomAssets && object instanceof ForgeRoom && object.geometryAssets.has(KotOR.ResourceTypes.wok)) {
    // A private resource name lets this module ship edited transitions without
    // the original, globally installed WOK taking precedence at runtime.
    const alias = "fr_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const rt = KotOR.ResourceTypes;
    const assets = new Map<number, Uint8Array>();
    for (const type of [rt.mdl, rt.mdx, rt.wok]) {
      const bytes = await KotOR.ResourceLoader.loadResource(type, resref);
      assets.set(type, bytes);
    }
    if (ModuleSession.current !== session || controller.module?.area !== area) return;
    for (const [type, bytes] of assets) KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, alias, bytes);
    object.setRoomName(alias);
    object.geometryAssets = assets;
    object.editedGeometry = true;
    struct.getFieldByLabel("RoomName").setValue(alias);
  }
  const root = (type === "room" ? area.are : area.git).RootNode;
  const list = root.getFieldByLabel(label) ?? root.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, label));
  const index = list.childStructs.length;
  const key = resourceKey(resref, resourceType);
  const placeEntry = object instanceof ForgeRoom && !area.rooms.length && !area.layout.rooms.length;
  const start = placeEntry ? firstRoomEntry(object as ForgeRoom) : undefined;
  const setEntry = (position: Vector3) => {
    for (const axis of ["x", "y", "z"] as const) {
      ifo.RootNode.getFieldByLabel(`Mod_Entry_${axis.toUpperCase()}`)?.setValue(position[axis]);
    }
  };
  const attach = () => {
    if (newTemplate && !options.referenceTemplate && !session.editedResources.has(key)) {
      session.editedResources.set(key, { resref, type: resourceType, gff: newTemplate });
    }
    if (start) setEntry(start);
    attachSceneObject(session, object, list, index);
  };
  syncSceneTransform(object, true, !!rotationAxes(object).length);
  options.onPlaced?.(object);
  attach();
  session.history.record({
    label: `Add ${object.getEditorName()}`,
    undo: () => {
      if (start) setEntry(entry);
      if (newTemplate && !options.referenceTemplate) {
        newTemplate = session.editedResources.get(key)?.gff ?? newTemplate;
        session.editedResources.delete(key);
      }
      detachSceneObject(session, object, list);
    },
    redo: attach,
  });
  return object;
}

export function setSceneEntry(position: Vector3) {
  const session = ModuleSession.current;
  const module = getSceneController().module;
  if (!module || module.area.git !== session?.payload.git) return;
  const fields = ["X", "Y", "Z"].map(axis => module.ifo.RootNode.getFieldByLabel(`Mod_Entry_${axis}`));
  if (fields.some(field => !field)) return;
  const before = fields.map(field => field.getValue());
  const after = position.toArray();
  const apply = (values: number[]) => fields.forEach((field, i) => field.setValue(values[i]));
  apply(after);
  session.history.record({ label: "Move module entry", undo: () => apply(before), redo: () => apply(after) });
}

function firstRoomEntry(room: ForgeRoom) {
  const faces = room.walkmesh?.walkableFaces ?? [];
  const offset = room.position.clone().sub(room.walkmeshOrigin);
  let best: Vector3 | undefined;
  let distance = Infinity;
  for (const face of faces) {
    const point = face.triangle.getMidpoint(new Vector3()).add(offset);
    const candidate = point.distanceToSquared(room.position);
    if (candidate < distance) {
      best = point;
      distance = candidate;
    }
  }
  if (best) best.z += 0.02;
  return best;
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
  const project = ProjectSession.current;
  if (project && findResourceFile(project, resref, type) && !findResourceFile(project, resref, type, session.data.name)) {
    void saveGlobalAsset(resref, type, gff.getExportBuffer()).catch(error => window.alert(String(error)));
  } else {
    session.editedResources.set(resourceKey(resref, type), { resref, type, gff });
    session.revision++;
  }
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
