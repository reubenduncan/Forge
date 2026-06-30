import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const ENCOUNTER_SCHEMA: TemplateSchema = {
  kind: "encounter",
  label: "Encounter",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "TemplateResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.RESREF },
        { field: "LocalizedName", label: "Name", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
        { field: "PaletteID", label: "Palette ID", type: DT.BYTE },
        { field: "PlayerOnly", label: "Player Only", type: DT.BYTE, widget: "checkbox" },
        { field: "Reset", label: "Reset", type: DT.BYTE, widget: "checkbox" },
        { field: "Active", label: "Active", type: DT.BYTE, widget: "checkbox" },
      ],
    },
    {
      id: "spawn",
      label: "Spawn Settings",
      fields: [
        { field: "Difficulty", label: "Difficulty", type: DT.INT, min: 0 },
        { field: "DifficultyIndex", label: "Difficulty Index", type: DT.INT, min: 0 },
        { field: "MaxCreatures", label: "Max Creatures", type: DT.INT, min: 1 },
        { field: "RecCreatures", label: "Recommended Creatures", type: DT.INT, min: 1 },
        { field: "Respawns", label: "Respawns", type: DT.INT, min: -1 },
        { field: "ResetTime", label: "Reset Time", type: DT.INT, min: 0 },
        { field: "SpawnOption", label: "Spawn Option", type: DT.INT },
        {
          field: "Faction",
          label: "Faction",
          type: DT.DWORD,
          widget: "dropdown",
          options: [
            { label: "Hostile", value: 0 },
            { label: "Friendly", value: 1 },
            { label: "Neutral", value: 2 },
            { label: "Part of Party", value: 9 },
          ],
        },
      ],
    },
    {
      id: "creatures",
      label: "Creature List",
      fields: [
        { field: "CreatureList", label: "Creatures", type: DT.LIST },
      ],
    },
    {
      id: "scripts",
      label: "Scripts",
      fields: [
        { field: "OnEntered", label: "On Entered", type: DT.RESREF },
        { field: "OnExhausted", label: "On Exhausted", type: DT.RESREF },
        { field: "OnExit", label: "On Exit", type: DT.RESREF },
        { field: "OnHeartbeat", label: "On Heartbeat", type: DT.RESREF },
        { field: "OnUserDefined", label: "On User Defined", type: DT.RESREF },
      ],
    },
  ],
};
