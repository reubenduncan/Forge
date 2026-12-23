import { ProjectSession, findResourceFile, refreshResourceIndex, readAsset } from "@/apps/forge/project/projectData";
import { saveGlobalAsset, saveProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { preserveRoomTransitions } from "./roomConnections";
import * as path from "path";
import * as fs from "fs";
import * as KotOR from "@/apps/forge/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { collectModelAssets, fetchTextureBuffer, fileExists, writeFile } from "@/apps/forge/helpers/AssetExtraction";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { ModuleSession } from "./ModuleSession";
import { overrideDirectory } from "./roomAssets";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { addSceneObject, refreshComponents } from "@/apps/forge/scene/sceneEditing";

export interface BlenderExchange {
  directory: string;
  resref: string;
  room?: ForgeRoom;
  assetOnly?: boolean;
  project?: ProjectSession;
  applied?: string;
  busy?: boolean;
  source?: string;
  session: ModuleSession;
}

export const blenderExchanges = new WeakMap<ForgeRoom, BlenderExchange>();

function blenderScript(source: string | undefined, resref: string, tsl: boolean) {
  return `import bpy
import addon_utils
from contextlib import contextmanager
from importlib import import_module
from mathutils import Quaternion
from uuid import uuid4
from pathlib import Path

folder = Path(__file__).resolve().parent
output = folder / "export"
output.mkdir(exist_ok=True)

@contextmanager
def legacy_action_curves():
    # Older KotORBlender versions use Action.fcurves for one slot per model node.
    if bpy.app.version < (5, 0) or hasattr(bpy.types.Action, "fcurves"):
        yield
        return
    from bpy_extras.anim_utils import action_ensure_channelbag_for_slot
    addon = next(item for item in bpy.context.preferences.addons if item.module.split(".")[-1] == "io_scene_kotor")
    animation_node = import_module(addon.module + ".scene.animnode").AnimationNode
    original_slot_lookup = animation_node.__dict__.get("get_or_create_action_slot")

    def slot_for_node(cls, action, id_type, name):
        # Blender keys the collection by its typed identifier, not the display name.
        for slot in action.slots:
            if slot.target_id_type == id_type and slot.name_display == name:
                return slot
        return action.slots.new(id_type=id_type, name=name)

    def curves(action):
        if not action.slots:
            return ()
        if len(action.slots) != 1:
            raise RuntimeError("This KotOR animation needs one Blender action slot per model node.")
        return action_ensure_channelbag_for_slot(action, action.slots[0]).fcurves

    bpy.types.Action.fcurves = property(curves)
    if original_slot_lookup is not None:
        animation_node.get_or_create_action_slot = classmethod(slot_for_node)
    try:
        yield
    finally:
        del bpy.types.Action.fcurves
        if original_slot_lookup is not None:
            animation_node.get_or_create_action_slot = original_slot_lookup

class FORGE_OT_export_room(bpy.types.Operator):
    bl_idname = "forge.export_room"
    bl_label = "Export Room to Forge"

    def execute(self, context):
        root = context.view_layer.objects.active
        if root is None or root.type != "EMPTY" or root.kb.dummytype != "MDLROOT":
            self.report({"ERROR"}, "Select the top-level KotOR model root.")
            return {"CANCELLED"}
        original_name = root.name
        selection = list(context.selected_objects)
        rotation_modes = []
        try:
            for obj in selection:
                obj.select_set(False)
            root.select_set(True)
            for obj in (root, *root.children_recursive):
                mode = obj.rotation_mode
                if mode == "QUATERNION":
                    continue
                rotation_modes.append((obj, mode))
                if mode == "AXIS_ANGLE":
                    angle, x, y, z = obj.rotation_axis_angle
                    rotation = Quaternion((x, y, z), angle)
                else:
                    rotation = obj.rotation_euler.to_quaternion()
                obj.rotation_mode = "QUATERNION"
                obj.rotation_quaternion = rotation
            root.name = "${resref}"
            version = uuid4().hex
            revision = output / version
            revision.mkdir()
            with legacy_action_curves():
                bpy.ops.kb.mdlexport(
                    filepath=str(revision / "${resref}.mdl"),
                    export_walkmeshes=True,
                    export_for_tsl=${tsl ? "True" : "False"},
                )
            if not all((revision / ("${resref}." + extension)).is_file() for extension in ("mdl", "mdx", "wok")):
                raise RuntimeError("Select the KotOR model root and export its walkmesh together with the mesh.")
            marker = output / (version + ".tmp")
            marker.write_text(version, encoding="ascii")
            marker.replace(output / "ready")
            self.report({"INFO"}, "Room exported to Forge")
            return {"FINISHED"}
        except Exception as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        finally:
            root.name = original_name
            for obj, mode in rotation_modes:
                obj.rotation_mode = mode
            root.select_set(False)
            for obj in selection:
                obj.select_set(True)

class FORGE_PT_room(bpy.types.Panel):
    bl_label = "Forge Room"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Forge"

    def draw(self, context):
        self.layout.label(text="Select the KotOR model root")
        self.layout.operator("forge.export_room")
        self.layout.label(text="Save new TGA/TPC/TXI files in the export folder")

bpy.utils.register_class(FORGE_OT_export_room)
bpy.utils.register_class(FORGE_PT_room)

def create_room(addon_module):
    root = bpy.data.objects.new("${resref}", None)
    bpy.context.collection.objects.link(root)
    root.kb.dummytype = "MDLROOT"
    root.kb.classification = "TILE"

    vertices = [(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)]
    faces = [(0, 1, 2), (0, 2, 3)]
    for name in ("Floor", "Walkmesh"):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = root
        if name == "Walkmesh":
            obj.kb.meshtype = "AABB"
            obj.kb.render = False
            obj.display_type = "WIRE"
            material_tools = import_module(addon_module + ".scene.material")
            material_tools.rebuild_walkmesh_materials(obj)
            stone = mesh.materials.find("wok_Stone")
            if stone < 0:
                raise RuntimeError("KotORBlender did not provide the Stone walkmesh surface.")
            for face in mesh.polygons:
                face.material_index = stone
        else:
            uv = mesh.uv_layers.new()
            for loop in mesh.loops:
                vertex = mesh.vertices[loop.vertex_index].co
                uv.data[loop.index].uv = ((vertex.x + 2) / 4, (vertex.y + 2) / 4)
    return root

def import_room():
    try:
        operator = bpy.ops.kb.mdlimport
        try:
            operator.get_rna_type()
        except KeyError:
            addon = next((module for module in addon_utils.modules() if module.__name__.split(".")[-1] == "io_scene_kotor"), None)
            if addon is None:
                raise RuntimeError("Install KotORBlender in this Blender version.")
            addon_utils.enable(addon.__name__, default_set=True)
            operator.get_rna_type()
        enabled_addon = next(addon for addon in bpy.context.preferences.addons if addon.module.split(".")[-1] == "io_scene_kotor")
        prefs = enabled_addon.preferences
        prefs.texture_search_paths = str(folder) + ";" + prefs.texture_search_paths
        prefs.lightmap_search_paths = str(folder) + ";" + prefs.lightmap_search_paths
        project = folder / "room.blend"
        (folder / "error.txt").unlink(missing_ok=True)
        if bpy.data.filepath and Path(bpy.data.filepath).resolve() == project:
            return
        existing = list(bpy.context.scene.objects)
        with legacy_action_curves():
            ${source ? `operator(filepath=str(folder / "${source}.mdl"), import_walkmeshes=True, build_materials=True)` : "create_room(enabled_addon.module)"}
        imported = [obj for obj in bpy.context.scene.objects if obj not in existing]
        root = next((obj for obj in imported if obj.type == "EMPTY" and obj.kb.dummytype == "MDLROOT"), None)
        if root is None:
            raise RuntimeError("KotORBlender did not create a room model root.")
        for obj in existing:
            obj.hide_set(True)
        for obj in imported:
            obj.select_set(False)
        root.select_set(True)
        bpy.context.view_layer.objects.active = root
        bpy.ops.wm.save_as_mainfile(filepath=str(project))
        (folder / "imported").write_text("ready", encoding="ascii")
    except Exception as error:
        (folder / "error.txt").write_text(str(error), encoding="utf8")
        print("Forge could not prepare the room.", error)

bpy.app.timers.register(import_room, first_interval=0.5)
`;
}

export async function openRoomInBlender(room?: ForgeRoom, assetOnly = false) {
  const session = ModuleSession.current;
  if (!session || (room && session.payload.git !== room.area.git)) return undefined;
  if (!window.electron?.openForgeRoomInBlender) throw new Error("Opening Blender requires Forge Desktop.");
  const project = ProjectSession.current;
  const folder = project?.target.type === "electron"
    ? { path: path.join(project.target.path, ...(project.settings.moduleAssetLayout === "type"
      ? ["models", "blender", session.data.name] : ["modules", session.data.name, "blender"])) }
    : await ForgeFileSystem.showOpenDirectoryDialog({ title: "Choose a Blender exchange folder" });
  if (!folder?.path || ModuleSession.current !== session) return undefined;
  const resref = "fr_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const directory = path.join(folder.path, resref);
  const target = { type: "electron" as const, path: directory };
  const source = room?.roomName;
  if (source) {
    if (!/^[a-z0-9_]{1,16}$/.test(source)) throw new Error("The room has an invalid resource name.");
    const rt = KotOR.ResourceTypes;
    for (const ext of ["mdl", "mdx", "wok"] as const) {
      const bytes = room.geometryAssets.get(rt[ext]) ?? await KotOR.ResourceLoader.loadResource(rt[ext], source);
      await writeFile(`${source}.${ext}`, bytes, target);
    }
    const textures = new Set<string>();
    await collectModelAssets(source, new Set(), new Set(), textures);
    for (const name of textures) {
      if (!/^[a-z0-9_]{1,16}$/i.test(name)) continue;
      const texture = await fetchTextureBuffer(name);
      if (!texture) continue;
      await writeFile(texture.filename, texture.buffer, target);
      if (texture.txi) await writeFile(`${name}.txi`, texture.txi, target);
    }
  }
  if (ModuleSession.current !== session) return undefined;
  const script = blenderScript(source, resref, KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL);
  await writeFile("forge_room.py", new TextEncoder().encode(script), target);
  await window.electron.openForgeRoomInBlender(path.join(directory, "forge_room.py"));
  const exchange: BlenderExchange = { directory, resref, source, room, session, assetOnly, project };
  if (room) blenderExchanges.set(room, exchange);
  return exchange;
}

function read(file: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => fs.readFile(file, (error, bytes) => error ? reject(error) : resolve(bytes)));
}

export async function reopenBlenderExchange(exchange: BlenderExchange) {
  if (exchange.assetOnly ? ProjectSession.current !== exchange.project : ModuleSession.current !== exchange.session) throw new Error("The project or scene has changed.");
  await window.electron.openForgeRoomInBlender(path.join(exchange.directory, "forge_room.py"));
}

export async function applyBlenderExport(exchange: BlenderExchange) {
  if (exchange.busy) return false;
  exchange.busy = true;
  try {
    return await reloadBlenderRoom(exchange);
  } finally {
    exchange.busy = false;
  }
}

async function reloadBlenderRoom(exchange: BlenderExchange) {
  const { directory, resref, room, session } = exchange;
  const active = () => exchange.assetOnly ? !!exchange.project && ProjectSession.current === exchange.project : ModuleSession.current === session &&
    (!room || (room.area.rooms.includes(room) && room.roomName === (exchange.applied ? resref : exchange.source)));
  if (!active()) throw new Error("The scene or room changed. Open the room in Blender again.");

  const root = { type: "electron" as const, path: directory };
  const decoder = new TextDecoder();
  if (await fileExists("error.txt", root)) {
    throw new Error(`Blender could not prepare the room. ${decoder.decode(await read(path.join(directory, "error.txt")))}`);
  }
  const exported = path.join(directory, "export");
  const marker = path.join(exported, "ready");
  if (!await fileExists("ready", { type: "electron", path: exported })) return false;
  const version = decoder.decode(await read(marker));
  if (!/^[a-f0-9]{32}$/.test(version)) throw new Error("Invalid Blender export marker.");
  if (version === exchange.applied) return false;
  const revision = path.join(exported, version);
  const rt = KotOR.ResourceTypes;
  const [mdl, mdx, wok] = await Promise.all(["mdl", "mdx", "wok"].map(ext => read(path.join(revision, `${resref}.${ext}`))));
  if (!mdl.length || !mdx.length || !wok.length) throw new Error("The Blender export is missing room geometry.");
  KotOR.OdysseyModel.FromBuffers(mdl, mdx);
  const parsed = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(wok));
  if (!parsed.walkableFaces.length) throw new Error("The exported WOK has no walkable faces.");

  const filenames = await new Promise<string[]>((resolve, reject) =>
    fs.readdir(exported, (error, entries) => error ? reject(error) : resolve(entries))
  );
  const textures = new Map<string, { resref: string; type: number; buffer: Uint8Array }>();
  for (const filename of filenames) {
    const match = /^([a-z0-9_]{1,16})\.(tga|tpc|txi)$/i.exec(filename);
    if (!match) continue;
    const resref = match[1].toLowerCase();
    const extension = match[2].toLowerCase();
    textures.set(`${resref}.${extension}`, { resref, type: rt[extension], buffer: await read(path.join(exported, filename)) });
  }

  const project = ProjectSession.current;
  if (project) await refreshResourceIndex(project);
  const override = project ? "" : path.join(KotOR.ApplicationProfile.directory, await overrideDirectory() ?? "Override");
  const target = { type: "electron" as const, path: override };
  if (!exchange.applied) {
    for (const ext of ["mdl", "mdx", "wok"]) {
      const exists = project
        ? findResourceFile(project, resref, rt[ext], session.data.name) || findResourceFile(project, resref, rt[ext])
        : await fileExists(`${resref}.${ext}`, target);
      if (exists) throw new Error(`A resource already uses ${resref}.${ext}.`);
    }
  }
  const replacements: string[] = [];
  const textureWrites = new Set(textures.keys());
  for (const [name, texture] of textures) {
    const existing = project && ((!exchange.assetOnly ? findResourceFile(project, texture.resref, texture.type, session.data.name) : undefined) ??
      findResourceFile(project, texture.resref, texture.type));
    if (project ? !existing : !await fileExists(name, target)) continue;
    const previous = existing ? (await readAsset(project.target, existing.file)).buffer : await read(path.join(target.path, name));
    if (previous.length === texture.buffer.length && previous.every((byte, i) => byte === texture.buffer[i])) {
      textureWrites.delete(name);
    } else {
      replacements.push(name);
    }
  }
  if (replacements.length && !window.confirm(`Replace these ${project ? "project" : "Override"} textures?\n\n${replacements.join("\n")}`)) {
    throw new Error("Texture replacements were cancelled.");
  }
  if (!active()) throw new Error("The scene changed before the export could load.");
  for (const [name, texture] of textures) {
    if (project) {
      if (!textureWrites.has(name)) continue;
      if (!exchange.assetOnly && findResourceFile(project, texture.resref, texture.type, session.data.name)) {
        session.geometryTextures.set(name, texture);
        KotOR.ResourceLoader.setCache(CacheScope.MODULE, texture.type, texture.resref, texture.buffer);
      } else await saveGlobalAsset(texture.resref, texture.type, texture.buffer);
    } else {
      if (textureWrites.has(name)) await writeFile(name, texture.buffer, target);
      KotOR.ResourceLoader.setCache(CacheScope.OVERRIDE, texture.type, texture.resref, texture.buffer);
      session.geometryTextures.set(name, texture);
    }
  }

  const transitions = room ? preserveRoomTransitions(room, parsed, wok) : undefined;
  const assets = new Map([[rt.mdl, mdl], [rt.mdx, mdx], [rt.wok, transitions?.output ?? wok]]);
  if (!active()) throw new Error("The scene changed before the export could load.");
  KotOR.MDLLoader.loader.reset();
  if (room) {
    for (const [type, bytes] of assets) KotOR.ResourceLoader.setCache(CacheScope.MODULE, type, resref, bytes);
    room.setRoomName(resref);
    room.geometryAssets = assets;
    room.editedGeometry ||= !transitions.allPreserved;
    room.sourceStruct.getFieldByLabel("RoomName").setValue(resref);
    await room.load(false);
    session.revision++;
    refreshComponents(session);
    const store = useForgeStore.getState();
    const selection = store.selection;
    const component = session.data.components.find(component => component.id === selection?.id);
    if (component && component.type === "room" && component.resref === resref) {
      store.setSelection({ ...selection, label: component.label });
    }
  } else if (exchange.assetOnly) {
    if (!project) throw new Error("Open a project to save the room asset.");
    // Rooms use module-local walkmeshes when placed, but the source asset is reusable.
    for (const [type, bytes] of assets) await saveProjectAsset(resref, type, bytes);
  } else {
    await addSceneObject("room", resref, {
      roomAssets: assets,
      keepRoomResref: true,
      onPlaced: object => {
        if (object instanceof ForgeRoom) {
          exchange.room = object;
          blenderExchanges.set(object, exchange);
        }
      },
    });
    if (!exchange.room) throw new Error("The scene changed before the new room could be added.");
  }
  exchange.applied = version;
  return true;
}
