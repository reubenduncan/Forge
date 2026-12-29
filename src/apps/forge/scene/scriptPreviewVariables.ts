import type { Vector3 } from "three";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";

export type PreviewVariableKind = "boolean" | "number" | "string" | "location";
export type PreviewLocation = { position: Vector3; bearing: number };
export type PreviewVariableValue = number | string | PreviewLocation;

export function formatPreviewValue(value: PreviewVariableValue) {
  return typeof value === "object" ? [...value.position.toArray(), value.bearing].map(value => Number(value.toFixed(3))).join(", ")
    : String(value);
}
export interface PreviewVariable {
  object?: ForgeGameObject;
  kind: PreviewVariableKind;
  key: string;
  value: PreviewVariableValue;
}

export function previewVariableId({ object, kind, key }: Pick<PreviewVariable, "object" | "kind" | "key">) {
  return JSON.stringify([object?.uuid, kind, key.toLowerCase()]);
}

export function previewObjectTag(object: ForgeGameObject) {
  return String(object.sourceStruct?.getFieldByLabel("Tag")?.getValue() ||
    object.blueprint?.RootNode.getFieldByLabel("Tag")?.getValue() || "");
}

export function previewObjectLabel(object: ForgeGameObject) {
  return previewObjectTag(object) || object.templateResRef || object.getEditorName();
}
