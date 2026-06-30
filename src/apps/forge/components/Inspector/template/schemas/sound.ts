import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const SOUND_SCHEMA: TemplateSchema = {
  kind: "sound",
  label: "Sound",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "TemplateResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.CEXOSTRING },
        { field: "LocName", label: "Name", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
        { field: "PaletteID", label: "Palette ID", type: DT.BYTE },
      ],
    },
    {
      id: "audio",
      label: "Audio Settings",
      fields: [
        { field: "Active", label: "Active", type: DT.BYTE, widget: "checkbox" },
        { field: "Continuous", label: "Continuous", type: DT.BYTE, widget: "checkbox" },
        { field: "Looping", label: "Looping", type: DT.BYTE, widget: "checkbox" },
        { field: "Positional", label: "Positional", type: DT.BYTE, widget: "checkbox" },
        { field: "Random", label: "Random", type: DT.BYTE, widget: "checkbox" },
        { field: "RandomPosition", label: "Random Position", type: DT.BYTE, widget: "checkbox" },
        { field: "Priority", label: "Priority", type: DT.BYTE },
        { field: "Volume", label: "Volume", type: DT.FLOAT, min: 0, max: 127 },
        { field: "VolumeVrtn", label: "Volume Variation", type: DT.FLOAT },
        { field: "PitchVariation", label: "Pitch Variation", type: DT.FLOAT },
        { field: "Times", label: "Times", type: DT.FLOAT },
        { field: "Interval", label: "Interval (ms)", type: DT.DWORD, min: 0 },
        { field: "IntervalVrtn", label: "Interval Variation", type: DT.DWORD, min: 0 },
        { field: "Hours", label: "Hours", type: DT.DWORD, min: 0, max: 24 },
        { field: "Elevation", label: "Elevation", type: DT.FLOAT },
        { field: "MinDistance", label: "Min Distance", type: DT.FLOAT, min: 0 },
        { field: "MaxDistance", label: "Max Distance", type: DT.FLOAT, min: 0 },
        { field: "RandomRangeX", label: "Random Range X", type: DT.FLOAT },
        { field: "RandomRangeY", label: "Random Range Y", type: DT.FLOAT },
      ],
    },
  ],
};
