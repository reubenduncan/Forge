import type { SelectionKind } from "@/apps/forge/store/forgeStore";
import * as KotOR from "@/KotOR";

const DT = KotOR.GFFDataType;

export type FieldWidget =
  | "text"
  | "number"
  | "checkbox"
  | "dropdown"
  | "locstring"
  | "vector"
  | "orientation"
  | "struct"
  | "list";

export interface DropdownOption {
  label: string;
  value: number | string;
}

/** 2DA table reference to populate a dropdown dynamically. */
export interface TwoDAReference {
  /** 2DA resref to load (e.g. "appearance", "placeables", "genericdoors", "baseitems"). */
  table: string;
  /** Column name for the display label (defaults to "label"). */
  labelColumn?: string;
  /** Column name for the dropdown value (defaults to "__index"). */
  valueColumn?: string;
  /** Column name for the model resref (used for 3D preview resolution). */
  modelColumn?: string;
}

export interface FieldDef {
  /** GFF field name (e.g. "Appearance", "TemplateResRef"). */
  field: string;
  /** Display label in the inspector. */
  label: string;
  /** GFF data type (BYTE, WORD, INT, FLOAT, etc.). */
  type: number;
  /** Widget to use for editing. Auto-derived from type if omitted. */
  widget?: FieldWidget;
  /** Dropdown options — sets widget to "dropdown". */
  options?: DropdownOption[];
  /** Reference to a 2DA table to populate dropdown options at runtime. */
  twoDA?: TwoDAReference;
  /** Min/max/step for number inputs. */
  min?: number;
  max?: number;
  step?: number;
  /** Short tooltip / help text. */
  description?: string;
  /** True if this field is readonly (e.g. TemplateResRef in some contexts). */
  readonly?: boolean;
  /** For struct/list fields, the schema for child fields. */
  children?: FieldDef[];
}

export interface FieldCategory {
  id: string;
  label: string;
  fields: FieldDef[];
}

export interface TemplateSchema {
  kind: SelectionKind;
  label: string;
  /** Model appearance field(s) used to resolve the 3D preview model. */
  appearanceField?: string;
  categories: FieldCategory[];
}

/** Infer widget from GFF data type. */
export function defaultWidgetForType(type: number): FieldWidget {
  switch (type) {
    case DT.CEXOSTRING:
    case DT.RESREF:
      return "text";
    case DT.CEXOLOCSTRING:
      return "locstring";
    case DT.VECTOR:
      return "vector";
    case DT.ORIENTATION:
      return "orientation";
    case DT.STRUCT:
      return "struct";
    case DT.LIST:
      return "list";
    case DT.VOID:
      return "text";
    default:
      return "number";
  }
}

/** Check if a numeric BYTE field is likely a boolean (0/1). */
export function isBooleanField(def: FieldDef): boolean {
  return (
    def.type === DT.BYTE &&
    !def.options &&
    (def.min === 0 || def.min === undefined) &&
    (def.max === 1 || def.max === undefined)
  );
}
