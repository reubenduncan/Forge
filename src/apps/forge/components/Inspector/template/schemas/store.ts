import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const STORE_SCHEMA: TemplateSchema = {
  kind: "store",
  label: "Store",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "ResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.CEXOSTRING },
        { field: "LocName", label: "Name", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
        { field: "ID", label: "ID", type: DT.BYTE },
      ],
    },
    {
      id: "economy",
      label: "Economy",
      fields: [
        { field: "BuySellFlag", label: "Buy/Sell Enabled", type: DT.BYTE, widget: "checkbox" },
        { field: "MarkUp", label: "Mark Up", type: DT.INT, min: 0, max: 100 },
        { field: "MarkDown", label: "Mark Down", type: DT.INT, min: 0, max: 100 },
        { field: "OnOpenStore", label: "On Open Store", type: DT.RESREF },
      ],
    },
    {
      id: "inventory",
      label: "Inventory",
      fields: [
        { field: "ItemList", label: "Items for Sale", type: DT.LIST },
      ],
    },
  ],
};
