import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: any;
  onChange: (value: any) => void;
}

export const LocStringField: React.FC<Props> = ({ def, value, onChange }) => {
  const text = value?.getValue?.() ?? "";
  return (
    <textarea
      className="h-12 w-full resize-none rounded border border-border bg-background px-1.5 py-1 text-xs text-foreground outline-none focus:border-primary"
      value={text}
      onChange={(e) => {
        const v = value;
        if (v?.addSubString && typeof v.addSubString === "function") {
          v.setRESREF(-1);
          const first = v.getString();
          if (first) first.str = e.target.value;
          else v.addSubString(e.target.value);
        }
        onChange(v);
      }}
      readOnly={def.readonly}
    />
  );
};
