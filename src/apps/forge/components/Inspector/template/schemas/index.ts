import type { SelectionKind } from "@/apps/forge/store/forgeStore";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
import { CREATURE_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/creature";
import { PLACEABLE_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/placeable";
import { DOOR_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/door";
import { ITEM_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/item";
import { TRIGGER_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/trigger";
import { WAYPOINT_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/waypoint";
import { SOUND_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/sound";
import { STORE_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/store";
import { ENCOUNTER_SCHEMA } from "@/apps/forge/components/Inspector/template/schemas/encounter";

export const TEMPLATE_SCHEMAS: Partial<Record<SelectionKind, TemplateSchema>> = {
  creature: CREATURE_SCHEMA,
  placeable: PLACEABLE_SCHEMA,
  door: DOOR_SCHEMA,
  item: ITEM_SCHEMA,
  trigger: TRIGGER_SCHEMA,
  waypoint: WAYPOINT_SCHEMA,
  sound: SOUND_SCHEMA,
  store: STORE_SCHEMA,
  encounter: ENCOUNTER_SCHEMA,
};
