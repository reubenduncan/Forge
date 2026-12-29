import { blenderCompatibility } from "./blenderCompatibility";

export const blenderModuleScript = `import bpy
import addon_utils
import json
import re
from contextlib import contextmanager
from importlib import import_module
from mathutils import Quaternion
from pathlib import Path
from struct import unpack_from
from time import time_ns
from uuid import uuid4

folder = Path(__file__).resolve().parent
manifest = json.loads((folder / "module.json").read_text(encoding="utf8"))
workspace = folder / (manifest["name"] + ".blend")
output = folder / "export"
output.mkdir(exist_ok=True)
rooms = {room["name"]: room for room in manifest["rooms"]}

${blenderCompatibility}

def addon():
    try:
        bpy.ops.kb.mdlimport.get_rna_type()
    except (KeyError, AttributeError):
        module = next((item for item in addon_utils.modules() if item.__name__.split(".")[-1] == "io_scene_kotor"), None)
        if module is None:
            raise RuntimeError("Install KotORBlender in this Blender version.")
        addon_utils.enable(module.__name__)
    return next(item for item in bpy.context.preferences.addons if item.module.split(".")[-1] == "io_scene_kotor")

def is_root(obj):
    return obj.type == "EMPTY" and obj.parent is None and obj.kb.dummytype == "MDLROOT"

def model_name(root):
    name = root.name.lower()
    if not re.fullmatch(r"[a-z0-9_]{1,16}", name):
        raise RuntimeError("Invalid KotOR model root name: " + root.name)
    existing = root.get("forge_room")
    if existing and existing != name:
        raise RuntimeError("Keep the imported room model name " + existing + " on its root.")
    return name

@contextmanager
def selected_root(root):
    context = bpy.context
    selected = list(context.selected_objects)
    active = context.view_layer.objects.active
    rotation_modes = []
    try:
        for obj in selected:
            obj.select_set(False)
        root.select_set(True)
        context.view_layer.objects.active = root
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
        yield
    finally:
        for obj, mode in rotation_modes:
            obj.rotation_mode = mode
        root.select_set(False)
        for obj in selected:
            obj.select_set(True)
        context.view_layer.objects.active = active

def write_room_blend(root, destination):
    scene = bpy.data.scenes.new(root.name)
    try:
        for obj in (root, *root.children_recursive):
            scene.collection.objects.link(obj)
        scene.view_layers[0].objects.active = root
        bpy.data.libraries.write(str(destination), {scene}, path_remap="ABSOLUTE")
    finally:
        bpy.data.scenes.remove(scene)

def export_rooms(roots):
    if not roots:
        raise RuntimeError("Select geometry under a KotOR model root, or export all module rooms.")
    named = [(model_name(root), root) for root in roots]
    if len({name for name, root in named}) != len(named):
        raise RuntimeError("Room model root names must be unique.")
    for name, root in named:
        if name not in rooms:
            raise RuntimeError("Add room " + name + " to the Forge module before exporting its geometry.")
        if any(abs(value - 1.0) > 0.0001 for value in root.scale) or any(
            abs(root.matrix_world.to_quaternion()[axis]) > 0.0001 for axis in (1, 2, 3)
        ):
            raise RuntimeError("Apply rotation and scale to geometry beneath the model root.")
    version = str(time_ns()) + "-" + uuid4().hex
    revision = output / version
    revision.mkdir()
    exported = []
    for name, root in named:
        room_folder = revision / name
        room_folder.mkdir()
        with selected_root(root), legacy_action_curves():
            walkmeshes = [obj for obj in root.children_recursive if obj.type == "MESH" and obj.kb.meshtype == "AABB"]
            original_wok = (folder / "rooms" / name / (name + ".wok")).read_bytes()
            has_faces = unpack_from("<I", original_wok, 80)[0] != 0
            if len(walkmeshes) > 1 or (has_faces and not walkmeshes):
                raise RuntimeError(name + " must have exactly one AABB walkmesh under its model root.")
            walkmesh = walkmeshes[0] if walkmeshes else None
            old_origin = tuple(walkmesh.kb.lytposition) if walkmesh else None
            try:
                if walkmesh:
                    walkmesh.kb.lytposition = rooms[name]["origin"]
                bpy.ops.kb.mdlexport(
                    filepath=str(room_folder / (name + ".mdl")),
                    export_walkmeshes=bool(walkmesh and (has_faces or len(walkmesh.data.polygons))),
                    export_for_tsl=manifest["tsl"],
                )
            finally:
                if walkmesh:
                    walkmesh.kb.lytposition = old_origin
            if not has_faces and not (walkmesh and len(walkmesh.data.polygons)):
                (room_folder / (name + ".wok")).write_bytes(original_wok)
        if not all((room_folder / (name + "." + ext)).is_file() for ext in ("mdl", "mdx", "wok")):
            raise RuntimeError("Incomplete MDL, MDX and WOK export for " + name)
        write_room_blend(root, room_folder / (name + ".blend"))
        exported.append({
            "name": name,
            "position": list(root.location),
            "previousPosition": list(root.get("forge_position", rooms[name]["position"])),
            "origin": rooms[name]["origin"],
        })
    # Publish only after every room in this batch has exported successfully.
    marker = output / (version + ".tmp")
    marker.write_text(json.dumps(exported), encoding="utf8")
    marker.replace(output / (version + ".json"))
    for name, root in named:
        root["forge_position"] = list(root.location)
    bpy.ops.wm.save_as_mainfile(filepath=str(workspace))

class FORGE_OT_export_module_rooms(bpy.types.Operator):
    bl_idname = "forge.export_module_rooms"
    bl_label = "Export Rooms to Forge"
    all_rooms: bpy.props.BoolProperty(default=False)

    def execute(self, context):
        try:
            if self.all_rooms:
                roots = [obj for obj in context.scene.objects if is_root(obj) and obj.get("forge_room") in rooms]
            else:
                roots = set()
                for obj in context.selected_objects:
                    while obj.parent:
                        obj = obj.parent
                    if is_root(obj):
                        roots.add(obj)
            export_rooms(sorted(roots, key=lambda obj: obj.name))
            self.report({"INFO"}, "Exported " + str(len(roots)) + " rooms to Forge")
            return {"FINISHED"}
        except Exception as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}

class FORGE_PT_module(bpy.types.Panel):
    bl_label = "Forge Module"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Forge"

    def draw(self, context):
        self.layout.operator("forge.export_module_rooms", text="Export Selected Rooms")
        self.layout.operator("forge.export_module_rooms", text="Export All Rooms").all_rooms = True

def prepare_module():
    try:
        preferences = addon().preferences
        textures = str(folder / "textures")
        for field in ("texture_search_paths", "lightmap_search_paths"):
            paths = getattr(preferences, field)
            if textures not in paths.split(";"):
                setattr(preferences, field, textures + ";" + paths)
        bpy.utils.register_class(FORGE_OT_export_module_rooms)
        bpy.utils.register_class(FORGE_PT_module)
        (folder / "error.txt").unlink(missing_ok=True)
        if not bpy.data.filepath or Path(bpy.data.filepath).resolve() != workspace:
            for obj in list(bpy.context.scene.objects):
                bpy.data.objects.remove(obj, do_unlink=True)
            bpy.context.scene.name = manifest["name"]
        imported = False
        known = {obj.get("forge_room"): obj for obj in bpy.context.scene.objects if is_root(obj)}
        for name, root in known.items():
            if name and name not in rooms:
                root["forge_removed"] = True
                for obj in (root, *root.children_recursive):
                    obj.hide_set(True)
        for name, room in rooms.items():
            if name in known:
                root = known[name]
                if root.get("forge_removed"):
                    del root["forge_removed"]
                    for obj in (root, *root.children_recursive):
                        obj.hide_set(False)
                previous = tuple(root.get("forge_position", room["position"]))
                if (root.location - type(root.location)(previous)).length < 0.0001:
                    root.location = room["position"]
                root["forge_position"] = room["position"]
                continue
            before = set(bpy.context.scene.objects)
            with legacy_action_curves():
                bpy.ops.kb.mdlimport(
                    filepath=str(folder / "rooms" / name / (name + ".mdl")),
                    import_walkmeshes=True, build_materials=True,
                )
            objects = set(bpy.context.scene.objects) - before
            root = next((obj for obj in objects if is_root(obj)), None)
            if root is None:
                raise RuntimeError("KotORBlender did not import " + name)
            root.name = name
            if root.name != name:
                raise RuntimeError("Another Blender object already uses " + name)
            root.location = room["position"]
            root["forge_room"] = name
            root["forge_position"] = room["position"]
            collection = bpy.data.collections.new(name)
            bpy.context.scene.collection.children.link(collection)
            for obj in objects:
                for owner in list(obj.users_collection):
                    owner.objects.unlink(obj)
                collection.objects.link(obj)
            known[name] = root
            imported = True
        if manifest.get("focus") in known:
            for obj in bpy.context.selected_objects:
                obj.select_set(False)
            root = known[manifest["focus"]]
            root.select_set(True)
            bpy.context.view_layer.objects.active = root
        if imported:
            bpy.ops.wm.save_as_mainfile(filepath=str(workspace))
    except Exception as error:
        (folder / "error.txt").write_text(str(error), encoding="utf8")
        print("Forge could not prepare the module:", error)

if __name__ == "__main__":
    if bpy.app.background:
        prepare_module()
    else:
        bpy.app.timers.register(prepare_module, first_interval=0.5)
`;
