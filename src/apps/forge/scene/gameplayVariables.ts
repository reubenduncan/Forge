import type { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import type { PreviewVariable } from "./scriptPreviewVariables";

export const gameplayLocalGroups = [
  "creatures", "doors", "placeables", "triggers", "encounters", "waypoints", "sounds", "stores",
] as const;

export type GameplayGlobal = Omit<PreviewVariable, "object">;
export type GameplayLocal = {
  group: typeof gameplayLocalGroups[number];
  index: number;
  slot: number;
  kind: "boolean" | "number";
  value: number;
};

export interface GameplayVariables {
  globals: GameplayGlobal[];
  locals: GameplayLocal[];
}

export function gameplayVariables(seeds: PreviewVariable[], area?: ForgeArea): GameplayVariables {
  const globals: GameplayGlobal[] = [];
  const locals: GameplayLocal[] = [];
  for (const { object, key, kind, value } of seeds) {
    if (!object) {
      globals.push({ key, kind, value });
    } else if (area && typeof value === "number" && (kind === "boolean" || kind === "number")) {
      // The editor and runtime both load these arrays in GIT order. Tags and
      // template ResRefs can be shared by multiple placed instances.
      for (const group of gameplayLocalGroups) {
        const index = area[group].findIndex(candidate => candidate === object);
        if (index < 0) continue;
        locals.push({ group, index, slot: Number(key), kind, value });
        break;
      }
    }
  }
  return { globals, locals };
}
