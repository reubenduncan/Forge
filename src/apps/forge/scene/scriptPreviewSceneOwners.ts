import type { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
const enteringEvents = new Set<string>(["ScriptOnEnter", "OnEntered"]);
const exitingEvents = new Set<string>(["ScriptOnExit"]);

export function previewEventDirection(field: string) {
  if (enteringEvents.has(field)) return "enter";
  if (exitingEvents.has(field)) return "exit";
  return undefined;
}

// These callers give OBJECT_SELF, GetModule(), and GetArea() identities without
// adding either object to the scene or touching the game runtime's state.
class PreviewSceneOwner extends ForgeGameObject {
  constructor(area: ForgeArea, private label: string) {
    super();
    this.setArea(area);
  }

  getEditorName() { return this.label; }
}

const ownersByArea = new WeakMap<ForgeArea, { area: ForgeGameObject; module: ForgeGameObject }>();

export function getPreviewSceneOwners(area: ForgeArea) {
  let owners = ownersByArea.get(area);
  if (!owners) {
    owners = { area: new PreviewSceneOwner(area, "Area"), module: new PreviewSceneOwner(area, "Module") };
    ownersByArea.set(area, owners);
  }
  return owners;
}
