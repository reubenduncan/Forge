import React, { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import * as KotOR from "@/KotOR";

const DT = KotOR.GFFDataType;

/** Formats a scalar GFF field value for display. */
function formatScalar(field: any): string {
  const type = field.getType();
  try {
    if (type === DT.VECTOR || type === DT.ORIENTATION) {
      const v = field.getVector?.() ?? field.getValue();
      if (v && typeof v === "object") {
        const parts = ["x", "y", "z", "w"]
          .filter((k) => k in v)
          .map((k) => `${k}: ${(+v[k]).toFixed(3)}`);
        return parts.join("  ");
      }
    }
    if (type === DT.VOID) {
      const v = field.getValue();
      const len = v?.length ?? v?.byteLength ?? 0;
      return `<binary ${len} bytes>`;
    }
    if (type === DT.CEXOLOCSTRING) {
      const s = field.getValue();
      return s != null && s !== "" ? String(s) : "(empty)";
    }
    const v = field.getValue();
    if (typeof v === "number") {
      return Number.isInteger(v) ? String(v) : v.toFixed(4);
    }
    return v != null ? String(v) : "";
  } catch {
    return "";
  }
}

const TYPE_NAME: Record<number, string> = {
  [DT.BYTE]: "byte",
  [DT.CHAR]: "char",
  [DT.WORD]: "word",
  [DT.SHORT]: "short",
  [DT.DWORD]: "dword",
  [DT.INT]: "int",
  [DT.DWORD64]: "dword64",
  [DT.INT64]: "int64",
  [DT.FLOAT]: "float",
  [DT.DOUBLE]: "double",
  [DT.CEXOSTRING]: "string",
  [DT.RESREF]: "resref",
  [DT.CEXOLOCSTRING]: "locstring",
  [DT.VOID]: "void",
  [DT.STRUCT]: "struct",
  [DT.LIST]: "list",
  [DT.ORIENTATION]: "orientation",
  [DT.VECTOR]: "vector",
};

const FieldRow: React.FC<{ field: any; depth: number }> = ({ field, depth }) => {
  const [open, setOpen] = useState(false);
  const type = field.getType();
  const label = field.getLabel();
  const isStruct = type === DT.STRUCT;
  const isList = type === DT.LIST;
  const indent = depth * 12 + 8;

  if (isStruct || isList) {
    const children: any[] = field.getChildStructs?.() ?? [];
    return (
      <>
        <div
          className="flex items-center gap-1 py-0.5 text-xs cursor-pointer hover:bg-accent/40"
          style={{ paddingLeft: indent }}
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
          )}
          <span className="font-medium text-foreground/90">{label}</span>
          <span className="text-[10px] text-muted-foreground">
            {isList ? `list · ${children.length}` : "struct"}
          </span>
        </div>
        {open &&
          (isList
            ? children.map((child, i) => (
                <StructFields key={i} struct={child} depth={depth + 1} prefix={`[${i}]`} />
              ))
            : children[0] && <StructFields struct={children[0]} depth={depth + 1} />)}
      </>
    );
  }

  return (
    <div
      className="flex items-start gap-2 py-0.5 text-xs hover:bg-accent/40"
      style={{ paddingLeft: indent }}
      title={`${label} (${TYPE_NAME[type] ?? type})`}
    >
      <span className="w-3 shrink-0" />
      <span className="min-w-[40%] max-w-[55%] shrink-0 truncate text-muted-foreground">
        {label}
      </span>
      <span className="flex-1 break-all font-mono text-foreground/90">
        {formatScalar(field)}
      </span>
    </div>
  );
};

const StructFields: React.FC<{ struct: any; depth: number; prefix?: string }> = ({
  struct,
  depth,
  prefix,
}) => {
  const fields: any[] = struct?.getFields?.() ?? [];
  return (
    <>
      {prefix && (
        <div
          className="py-0.5 text-[10px] font-semibold uppercase text-muted-foreground/70"
          style={{ paddingLeft: depth * 12 + 8 }}
        >
          {prefix}
        </div>
      )}
      {fields.map((f, i) => (
        <FieldRow key={`${f.getLabel?.()}:${i}`} field={f} depth={depth} />
      ))}
    </>
  );
};

/** Read-only recursive property grid for a GFF struct (e.g. .ifo/.are/instance). */
export const GFFFieldsView: React.FC<{ struct: any; className?: string }> = ({
  struct,
  className,
}) => {
  if (!struct?.getFields) {
    return (
      <div className="p-3 text-xs text-muted-foreground">No GFF data available.</div>
    );
  }
  return (
    <div className={cn("py-1", className)}>
      <StructFields struct={struct} depth={0} />
    </div>
  );
};
