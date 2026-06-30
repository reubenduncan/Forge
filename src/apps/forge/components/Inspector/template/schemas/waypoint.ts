import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const WAYPOINT_SCHEMA: TemplateSchema = {
  kind: "waypoint",
  label: "Waypoint",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "TemplateResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.RESREF },
        { field: "LocalizedName", label: "Name", type: DT.CEXOLOCSTRING },
        { field: "Description", label: "Description", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
        { field: "Appearance", label: "Appearance", type: DT.BYTE },
        { field: "PaletteID", label: "Palette ID", type: DT.BYTE },
      ],
    },
    {
      id: "map-note",
      label: "Map Note",
      fields: [
        { field: "HasMapNote", label: "Has Map Note", type: DT.BYTE, widget: "checkbox" },
        { field: "MapNote", label: "Map Note", type: DT.CEXOLOCSTRING },
        { field: "MapNoteEnabled", label: "Map Note Enabled", type: DT.BYTE, widget: "checkbox" },
        { field: "LinkedTo", label: "Linked To", type: DT.CEXOSTRING },
      ],
    },
  ],
};
