import React from "react";
import type { FieldDef } from "@/apps/forge/components/Inspector/template/Schema";

interface Props {
  def: FieldDef;
  value: { x: number; y: number; z: number; w: number };
  onChange: (value: { x: number; y: number; z: number; w: number }) => void;
}

export const OrientationField: React.FC<Props> = ({ def, value, onChange }) => {
  const v = value ?? { x: 0, y: 0, z: 0, w: 1 };
  const set = (key: "x" | "y" | "z" | "w", raw: string) => {
    const n = parseFloat(raw);
    if (!isNaN(n)) onChange({ ...v, [key]: n });
  };
  return (
    <div className="flex gap-1">
      {(["x", "y", "z", "w"] as const).map((k) => (
        <label key={k} className="flex items-center gap-0.5">
          <span className="text-[10px] text-muted-foreground w-2">{k}</span>
          <input
            className="h-5 w-12 rounded border border-border bg-background px-1 text-[10px] text-foreground outline-none focus:border-primary"
            type="number"
            step="0.001"
            value={Number(v[k]).toFixed(3)}
            onChange={(e) => set(k, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
};
