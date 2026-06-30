import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: number;
  onChange: (value: number) => void;
}

export const NumberField: React.FC<Props> = ({ def, value, onChange }) => {
  return (
    <input
      className="h-6 w-full rounded border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:border-primary"
      type="number"
      value={value ?? 0}
      onChange={(e) => {
        const v = parseFloat(e.target.value);
        if (!isNaN(v)) onChange(v);
      }}
      min={def.min}
      max={def.max}
      step={def.step ?? 1}
      readOnly={def.readonly}
    />
  );
};
