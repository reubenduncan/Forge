import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: string;
  onChange: (value: string) => void;
}

export const TextField: React.FC<Props> = ({ def, value, onChange }) => {
  return (
    <input
      className="h-6 w-full rounded border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:border-primary"
      type="text"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={def.description ?? def.label}
      readOnly={def.readonly}
    />
  );
};
