import { ResRefPickerButton } from "@/apps/forge/components/Project/ResourcePicker";
import React, { useLayoutEffect, useState } from "react";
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

interface FieldEditing {
  allows?: (field: KotOR.GFFField, depth: number) => boolean;
  changed: (field: KotOR.GFFField) => void;
}

const numberRanges = new Map<number, [number, number]>([
  [DT.BYTE, [0, 255]],
  [DT.WORD, [0, 65535]],
  [DT.SHORT, [-32768, 32767]],
  [DT.INT, [-2147483648, 2147483647]],
  [DT.DWORD, [0, 4294967295]],
]);

function ScalarEditor({ field, changed }: { field: KotOR.GFFField; changed: FieldEditing["changed"] }) {
  const type = field.getType();
  const label = field.getLabel();
  const range = numberRanges.get(type);
  const numeric = !!range || type === DT.FLOAT || type === DT.DOUBLE;
  const local = type === DT.CEXOLOCSTRING;
  const read = () => {
    try {
      return String(field.getValue() ?? "");
    } catch {
      return "";
    }
  };
  const value = read();
  const [draft, setDraft] = useState(value);
  useLayoutEffect(() => { setDraft(value); }, [field, value]);
  if (!numeric && !local && type !== DT.CEXOSTRING && type !== DT.RESREF && type !== DT.CHAR) {
    return <>{formatScalar(field)}</>;
  }
  return <div className="flex min-w-0 items-center gap-1"><input
    aria-label={label}
    className="w-full min-w-0 rounded border border-border bg-background px-1"
    type={numeric ? "number" : "text"}
    min={range?.[0]}
    max={range?.[1]}
    step={range ? 1 : "any"}
    maxLength={type === DT.RESREF ? 16 : type === DT.CHAR ? 1 : undefined}
    value={draft}
    onChange={event => setDraft(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
    onBlur={event => {
      const input = event.currentTarget;
      const old = read();
      if (input.value === String(old ?? "")) return;
      if (!input.validity.valid || (numeric && !Number.isFinite(input.valueAsNumber)) ||
        (type === DT.RESREF && !/^[a-z0-9_]*$/i.test(input.value))) {
        setDraft(old);
        return;
      }
      if (local) {
        const text = field.getCExoLocString();
        const first = text.getString();
        text.setRESREF(-1);
        if (first) first.str = input.value;
        else text.addSubString(input.value);
      } else {
        field.setValue(numeric ? input.valueAsNumber : input.value);
      }
      setDraft(read());
      changed(field);
    }}
  />
  {type === DT.RESREF && label !== "Tag" && <ResRefPickerButton field={label} value={read()} onSelect={resref => {
    field.setValue(resref);
    setDraft(read());
    changed(field);
  }} />}
  </div>;
}

const FieldRow: React.FC<{ field: KotOR.GFFField; depth: number; editing?: FieldEditing }> = ({ field, depth, editing }) => {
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
                <StructFields key={i} struct={child} depth={depth + 1} editing={editing} prefix={`[${i}]`} />
              ))
            : children[0] && <StructFields struct={children[0]} depth={depth + 1} editing={editing} />)}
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
        {editing && (editing.allows?.(field, depth) ?? true)
          ? <ScalarEditor key={field.uuid} field={field} changed={editing.changed} />
          : formatScalar(field)}
      </span>
    </div>
  );
};

const StructFields: React.FC<{ struct: any; depth: number; prefix?: string; editing?: FieldEditing }> = ({
  struct,
  depth,
  prefix,
  editing,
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
        <FieldRow key={`${f.getLabel?.()}:${i}`} field={f} depth={depth} editing={editing} />
      ))}
    </>
  );
};

/** Read-only recursive property grid for a GFF struct (e.g. .ifo/.are/instance). */
export const GFFFieldsView: React.FC<{ struct: any; className?: string; editing?: FieldEditing }> = ({
  struct,
  className,
  editing,
}) => {
  if (!struct?.getFields) {
    return (
      <div className="p-3 text-xs text-muted-foreground">No GFF data available.</div>
    );
  }
  return (
    <div className={cn("py-1", className)}>
      <StructFields struct={struct} depth={0} editing={editing} />
    </div>
  );
};
