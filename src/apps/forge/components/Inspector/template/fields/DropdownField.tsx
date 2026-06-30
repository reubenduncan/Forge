import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: number | string;
  onChange: (value: number | string) => void;
}

export const DropdownField: React.FC<Props> = ({ def, value, onChange }) => {
  const opts = def.options ?? [];
  return (
    <select
      className="h-6 w-full rounded border border-border bg-background px-1 text-xs text-foreground outline-none focus:border-primary"
      value={String(value ?? 0)}
      onChange={(e) => {
        const raw = e.target.value;
        const num = Number(raw);
        onChange(!isNaN(num) && raw.trim() !== "" ? num : raw);
      }}
      disabled={def.readonly}
    >
      {opts.map((opt) => (
        <option key={String(opt.value)} value={String(opt.value)}>
          {opt.label}
        </option>
      ))}
    </select>
  );
};
