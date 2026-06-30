import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const ITEM_SCHEMA: TemplateSchema = {
  kind: "item",
  label: "Item",
  appearanceField: "BaseItem",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "TemplateResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.CEXOSTRING },
        { field: "LocalizedName", label: "Localized Name", type: DT.CEXOLOCSTRING },
        { field: "Description", label: "Description", type: DT.CEXOLOCSTRING },
        { field: "DescIdentified", label: "Description (Identified)", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
      ],
    },
    {
      id: "properties",
      label: "Properties",
      fields: [
        { field: "BaseItem", label: "Base Item", type: DT.INT, twoDA: { table: "baseitems", modelColumn: "defaultmodel" } },
        { field: "ModelVariation", label: "Model Variation", type: DT.BYTE, min: 1 },
        { field: "AddCost", label: "Additional Cost", type: DT.DWORD, min: 0 },
        { field: "Cost", label: "Cost", type: DT.DWORD, min: 0 },
        { field: "StackSize", label: "Stack Size", type: DT.WORD, min: 1 },
        { field: "Charges", label: "Charges", type: DT.BYTE, min: 0 },
        { field: "UpgradeLevel", label: "Upgrade Level", type: DT.BYTE, min: 0 },
        { field: "PaletteID", label: "Palette ID", type: DT.BYTE },
      ],
    },
    {
      id: "flags",
      label: "Flags",
      fields: [
        { field: "Identified", label: "Identified", type: DT.BYTE, widget: "checkbox" },
        { field: "Plot", label: "Plot", type: DT.BYTE, widget: "checkbox" },
        { field: "Stolen", label: "Stolen", type: DT.BYTE, widget: "checkbox" },
      ],
    },
    {
      id: "properties-list",
      label: "Item Properties",
      fields: [
        { field: "PropertiesList", label: "Properties", type: DT.LIST },
      ],
    },
  ],
};
