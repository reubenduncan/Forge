import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: any[];
}

export const ListField: React.FC<Props> = ({ def, value }) => {
  const items = value ?? [];
  return (
    <div className="rounded border border-border/50 bg-muted/20 p-1.5 text-[10px] text-muted-foreground">
      {def.label} ({items.length} items)
    </div>
  );
};
