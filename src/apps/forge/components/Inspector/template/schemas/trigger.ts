import * as KotOR from "@/KotOR";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
const DT = KotOR.GFFDataType;

export const TRIGGER_SCHEMA: TemplateSchema = {
  kind: "trigger",
  label: "Trigger",
  categories: [
    {
      id: "identity",
      label: "Identity",
      fields: [
        { field: "TemplateResRef", label: "ResRef", type: DT.RESREF, readonly: true },
        { field: "Tag", label: "Tag", type: DT.CEXOSTRING },
        { field: "LocalizedName", label: "Name", type: DT.CEXOLOCSTRING },
        { field: "Comment", label: "Comment", type: DT.CEXOSTRING },
        { field: "Cursor", label: "Cursor", type: DT.BYTE },
        { field: "HighlightHeight", label: "Highlight Height", type: DT.FLOAT },
        { field: "LoadScreenID", label: "Load Screen ID", type: DT.WORD },
        { field: "PortraitId", label: "Portrait ID", type: DT.WORD },
        { field: "Type", label: "Type", type: DT.INT },
      ],
    },
    {
      id: "trap",
      label: "Trap",
      fields: [
        { field: "TrapFlag", label: "Trap Flag", type: DT.BYTE, widget: "checkbox" },
        { field: "TrapType", label: "Trap Type", type: DT.BYTE },
        { field: "TrapDetectable", label: "Trap Detectable", type: DT.BYTE, widget: "checkbox" },
        { field: "TrapDetectDC", label: "Trap Detect DC", type: DT.INT, min: 0 },
        { field: "TrapDisarmable", label: "Trap Disarmable", type: DT.BYTE, widget: "checkbox" },
        { field: "DisarmDC", label: "Disarm DC", type: DT.BYTE, min: 0 },
        { field: "TrapOneShot", label: "Trap One Shot", type: DT.BYTE, widget: "checkbox" },
        { field: "AutoRemoveKey", label: "Auto Remove Key", type: DT.BYTE, widget: "checkbox" },
        { field: "KeyName", label: "Key Name", type: DT.CEXOSTRING },
        { field: "Faction", label: "Faction", type: DT.DWORD },
      ],
    },
    {
      id: "scripts",
      label: "Scripts",
      fields: [
        { field: "ScriptOnHeartbeat", label: "On Heartbeat", type: DT.RESREF },
        { field: "ScriptOnEnter", label: "On Enter", type: DT.RESREF },
        { field: "ScriptOnExit", label: "On Exit", type: DT.RESREF },
        { field: "ScriptOnUserDefine", label: "On User Defined", type: DT.RESREF },
        { field: "OnClick", label: "On Click", type: DT.RESREF },
        { field: "OnDisarm", label: "On Disarm", type: DT.RESREF },
        { field: "OnTrapTriggered", label: "On Trap Triggered", type: DT.RESREF },
      ],
    },
  ],
};
