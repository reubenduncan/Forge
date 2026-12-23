import { ResRefPickerButton } from "@/apps/forge/components/Project/ResourcePicker";
import { GFFDataType } from "@/enums/resource/GFFDataType";
import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: string;
  onChange: (value: string) => void;
}

export const TextField: React.FC<Props> = ({ def, value, onChange }) => {
  const resref = def.type === GFFDataType.RESREF;
  return (
    <div className="flex min-w-0 items-center gap-1">
    <input
      className="h-6 w-full rounded border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:border-primary"
      type="text"
      maxLength={resref ? 16 : undefined}
      aria-label={def.label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={def.description ?? def.label}
      readOnly={def.readonly}
    />
    {resref && !def.readonly && def.field !== "Tag" && <ResRefPickerButton field={def.field} value={value} onSelect={onChange} />}
    </div>
  );
};
