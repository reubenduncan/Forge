export const blenderCompatibility = `@contextmanager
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
            animation_node.get_or_create_action_slot = original_slot_lookup`;
