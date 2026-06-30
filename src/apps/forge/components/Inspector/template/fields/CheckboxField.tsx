import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: boolean;
  onChange: (value: boolean) => void;
}

export const CheckboxField: React.FC<Props> = ({ def, value, onChange }) => {
  return (
    <label className="flex h-6 items-center gap-1.5 cursor-pointer">
      <input
        className="h-3.5 w-3.5 accent-primary"
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        readOnly={def.readonly}
      />
      {def.description && (
        <span className="text-[10px] text-muted-foreground">{def.description}</span>
      )}
    </label>
  );
};
