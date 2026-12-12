import type { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";

export type SceneMarkerType = keyof typeof MODULE_COMPONENT_ICONS;

const storageKey = "forge.scene-marker-visibility";
const defaults: Record<SceneMarkerType, boolean> = {
  room: false,
  creature: false,
  door: false,
  placeable: false,
  item: false,
  trigger: true,
  encounter: false,
  waypoint: true,
  sound: true,
  store: false,
  camera: true,
};

export function readSceneMarkerSettings() {
  const settings = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    for (const type of Object.keys(defaults) as SceneMarkerType[]) {
      if (typeof saved?.[type] === "boolean") settings[type] = saved[type];
    }
  } catch {
    // Keep defaults if storage is unavailable or the saved data is malformed.
  }
  return settings;
}

export function writeSceneMarkerSettings(settings: Record<SceneMarkerType, boolean>) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // The toggles still work for the current session.
  }
}
