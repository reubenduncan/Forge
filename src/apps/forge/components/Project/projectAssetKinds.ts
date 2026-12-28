import { FileCode, MessageSquare } from "lucide-react";
import { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";
import { COMPONENT_GROUPS } from "@/apps/forge/module/moduleTypes";
import type { PlacementType } from "@/apps/forge/scene/sceneEditing";

export type AssetKind = Exclude<PlacementType, "room" | "camera"> | "dialogue" | "script";

export const assetKindLabel = (kind: AssetKind) =>
  kind === "creature" ? "Character" : kind[0].toUpperCase() + kind.slice(1);

export const projectAssetKinds = [
  { kind: "dialogue" as const, Icon: MessageSquare },
  { kind: "script" as const, Icon: FileCode },
  ...COMPONENT_GROUPS.flatMap(({ type }) => type === "room" || type === "camera"
    ? [] : [{ kind: type, Icon: MODULE_COMPONENT_ICONS[type] }]),
];
