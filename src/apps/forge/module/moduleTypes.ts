import { SelectionKind } from "@/apps/forge/store/forgeStore";

/** Component categories shown in the module tree (grouped by template type). */
export type ComponentType =
  | "room"
  | "creature"
  | "door"
  | "placeable"
  | "trigger"
  | "encounter"
  | "waypoint"
  | "sound"
  | "store"
  | "camera"
  | "item";

export interface ModuleComponent {
  /** Stable id, unique within the module (e.g. "creature:3"). */
  id: string;
  type: ComponentType;
  /** Display label (tag or template resref or fallback). */
  label: string;
  resref?: string;
  tag?: string;
  /** Index within its GIT list (or room list). */
  index: number;
}

export interface ModuleData {
  /** Module resref (file basename without extension). */
  name: string;
  displayName?: string;
  memoryScene?: boolean;
  /** Primary area resref (from the IFO area list / ARE). */
  areaResref?: string;
  /** Resrefs of the module-level GFFs for the inspector. */
  ifoResref?: string;
  areResref?: string;
  gitResref?: string;
  components: ModuleComponent[];
}

/** Ordered metadata for each component group (label + selection kind). */
export const COMPONENT_GROUPS: {
  type: ComponentType;
  label: string;
  selectionKind: SelectionKind;
}[] = [
  { type: "room", label: "Rooms", selectionKind: "room" },
  { type: "creature", label: "Characters", selectionKind: "creature" },
  { type: "door", label: "Doors", selectionKind: "door" },
  { type: "placeable", label: "Placeables", selectionKind: "placeable" },
  { type: "trigger", label: "Triggers", selectionKind: "trigger" },
  { type: "encounter", label: "Encounters", selectionKind: "encounter" },
  { type: "waypoint", label: "Waypoints", selectionKind: "waypoint" },
  { type: "sound", label: "Sounds", selectionKind: "sound" },
  { type: "store", label: "Stores", selectionKind: "store" },
  { type: "item", label: "Items", selectionKind: "item" },
  { type: "camera", label: "Cameras", selectionKind: "camera" },
];

export interface ComponentGroup {
  type: ComponentType;
  label: string;
  selectionKind: SelectionKind;
  items: ModuleComponent[];
}

/** Groups a flat component list into ordered, non-empty groups for the tree. */
export function groupComponents(components: ModuleComponent[]): ComponentGroup[] {
  const byType = new Map<ComponentType, ModuleComponent[]>();
  for (const c of components) {
    if (!byType.has(c.type)) byType.set(c.type, []);
    byType.get(c.type)!.push(c);
  }
  return COMPONENT_GROUPS.filter((g) => (byType.get(g.type)?.length ?? 0) > 0).map(
    (g) => ({ ...g, items: byType.get(g.type)! })
  );
}
