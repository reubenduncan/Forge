import { ComponentType, ModuleComponent } from "@/apps/forge/module/moduleTypes";

/** A raw GIT instance as extracted from a GFF struct (engine-agnostic). */
export interface RawInstance {
  resref?: string;
  tag?: string;
  /** Camera id for camera instances. */
  cameraId?: number;
}

/** Per-type raw lists pulled from the GIT (+ room names from the ARE). */
export interface RawModuleLists {
  item?: RawInstance[];
  room?: string[];
  creature?: RawInstance[];
  door?: RawInstance[];
  placeable?: RawInstance[];
  trigger?: RawInstance[];
  encounter?: RawInstance[];
  waypoint?: RawInstance[];
  sound?: RawInstance[];
  store?: RawInstance[];
  camera?: RawInstance[];
}

const TYPE_LABEL: Record<ComponentType, string> = {
  room: "Room",
  creature: "Creature",
  door: "Door",
  placeable: "Placeable",
  trigger: "Trigger",
  encounter: "Encounter",
  waypoint: "Waypoint",
  sound: "Sound",
  store: "Store",
  camera: "Camera",
  item: "Item",
};

function labelFor(type: ComponentType, inst: RawInstance, index: number): string {
  if (type === "camera") return `Camera ${inst.cameraId ?? index}`;
  return inst.tag?.trim() || inst.resref?.trim() || `${TYPE_LABEL[type]} ${index + 1}`;
}

/** Builds the flat component list for the module tree from raw GIT/ARE lists. */
export function buildComponents(raw: RawModuleLists): ModuleComponent[] {
  const out: ModuleComponent[] = [];

  // Rooms come from the ARE as plain names.
  (raw.room ?? []).forEach((name, index) => {
    const label = name?.trim() || `Room ${index + 1}`;
    out.push({ id: `room:${index}`, type: "room", label, resref: name, index });
  });

  const instanceTypes: ComponentType[] = [
    "creature",
    "door",
    "placeable",
    "trigger",
    "encounter",
    "waypoint",
    "sound",
    "store",
    "item",
    "camera",
  ];

  for (const type of instanceTypes) {
    const list = (raw as Record<string, RawInstance[] | undefined>)[type] ?? [];
    list.forEach((inst, index) => {
      out.push({
        id: `${type}:${index}`,
        type,
        label: labelFor(type, inst, index),
        resref: inst.resref,
        tag: inst.tag,
        index,
      });
    });
  }

  return out;
}
