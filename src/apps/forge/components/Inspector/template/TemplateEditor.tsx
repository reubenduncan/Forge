import { CreatureItemsEditor, isCreatureItemList } from "./CreatureItemsEditor";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";
import { Button } from "@/apps/forge/ui/button";
import { CreatureListEditor, isCreatureList } from "./CreatureListEditor";
import { sceneObject, updateSceneTemplate } from "@/apps/forge/scene/sceneEditing";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import React, { useState, useEffect, useMemo } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ForgeSelection } from "@/apps/forge/store/forgeStore";
import type { TemplateSchema, FieldDef, DropdownOption } from "@/apps/forge/components/Inspector/template/Schema";
import { defaultWidgetForType, isBooleanField } from "@/apps/forge/components/Inspector/template/Schema";
import { loadTemplateGFF, loadTemplateByResRef, templateKindToResType } from "@/apps/forge/components/Inspector/template/TemplateLoader";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { TemplateModelPreview } from "@/apps/forge/components/Inspector/template/TemplateModelPreview";
import { getArchiveProvider } from "@/apps/forge/fs/archiveProvider";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import * as KotOR from "@/KotOR";
import {
  TextField, NumberField, CheckboxField, DropdownField,
  LocStringField, VectorField, OrientationField, StructField, ListField,
} from "@/apps/forge/components/Inspector/template/fields";

const Section: React.FC<{
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-border">
      <div
        className="flex h-7 items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer hover:bg-accent/40"
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {title}
      </div>
      {open && <div className="pb-1">{children}</div>}
    </div>
  );
};

interface FieldRowProps {
  def: FieldDef;
  struct: any;
  dynOptions?: DropdownOption[];
  onChange?: () => void;
}

const FieldRow: React.FC<FieldRowProps> = ({ def, struct, dynOptions, onChange }) => {
  if (!struct?.getFieldByLabel) return null;

  const [, rerender] = useState(0);
  const field = struct.getFieldByLabel(def.field);
  if (!field) return null;

  const gffType = field.getType();
  const widget = def.widget ?? defaultWidgetForType(gffType);
  const effectiveWidget = dynOptions?.length
    ? "dropdown"
    : !def.options && isBooleanField(def)
    ? "checkbox"
    : widget;

  const handleChange = (value: any) => {
    try {
      if (gffType === KotOR.GFFDataType.RESREF && (typeof value !== "string" || !/^[a-z0-9_]{0,16}$/i.test(value))) return;
      field.setValue(value);
      rerender(revision => revision + 1);
      onChange?.();
    } catch (e) {
      console.warn("Failed to set field value:", def.field, value, e);
    }
  };

  const mergedDef = useMemo(() => {
    if (dynOptions?.length) return { ...def, options: dynOptions };
    return def;
  }, [def, dynOptions]);

  const renderWidget = () => {
    switch (effectiveWidget) {
      case "checkbox": {
        const v = field.getValue();
        return <CheckboxField def={mergedDef} value={!!v} onChange={(v) => handleChange(v ? 1 : 0)} />;
      }
      case "dropdown": {
        const v = field.getValue();
        return <DropdownField def={mergedDef} value={v ?? 0} onChange={handleChange} />;
      }
      case "text": {
        const v = field.getValue();
        return <TextField def={mergedDef} value={v != null ? String(v) : ""} onChange={handleChange} />;
      }
      case "number": {
        const v = field.getValue();
        return <NumberField def={mergedDef} value={v != null ? Number(v) : 0} onChange={handleChange} />;
      }
      case "locstring": {
        const v = field.getCExoLocString();
        return <LocStringField def={mergedDef} value={v} onChange={handleChange} />;
      }
      case "vector": {
        const v = field.getVector?.() ?? field.getValue();
        return <VectorField def={mergedDef} value={(v as any) ?? { x: 0, y: 0, z: 0 }} onChange={handleChange} />;
      }
      case "orientation": {
        const v = field.getValue();
        return <OrientationField def={mergedDef} value={(v as any) ?? { x: 0, y: 0, z: 0, w: 1 }} onChange={handleChange} />;
      }
      case "struct":
        return <StructField def={mergedDef} value={field.getChildStructs?.()} />;
      case "list":
        return <ListField def={mergedDef} value={field.getChildStructs?.()} />;
      default:
        return <span className="text-[10px] text-muted-foreground">{String(field.getValue() ?? "")}</span>;
    }
  };

  return (
    <div className="flex items-center gap-2 px-3 py-1 text-xs min-h-6">
      <span className="min-w-[35%] shrink-0 text-muted-foreground truncate" title={def.label}>
        {def.label}
      </span>
      <span className="flex-1">{renderWidget()}</span>
    </div>
  );
};

/** Load a 2DA table and return rows as dropdown options. */
async function loadTwoDAOptions(
  ref: { table: string; labelColumn?: string; valueColumn?: string }
): Promise<DropdownOption[]> {
  try {
    const buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes["2da"], ref.table);
    if (!buffer) return [];
    const twoDA = new KotOR.TwoDAObject(buffer);
    const labelCol = ref.labelColumn ?? "label";
    const valueCol = ref.valueColumn ?? "__index";
    const options: DropdownOption[] = [];
    for (let i = 0; i < twoDA.RowCount; i++) {
      const row = twoDA.rows[i];
      if (!row) continue;
      const rawLabel = row[labelCol];
      const rawValue = row[valueCol];
      if (rawValue == null) continue;
      const label = String(rawLabel ?? rawValue).replace(/\0.*$/, "").trim();
      const num = Number(rawValue);
      const value = !isNaN(num) ? num : rawValue;
      options.push({ label, value });
    }
    return options;
  } catch (e) {
    console.warn("Failed to load 2DA table:", ref.table, e);
    return [];
  }
}

/** Resolve model resref from a 2DA row. */
async function resolveModelResref(
  appearanceField: string | undefined,
  struct: any,
  schema: TemplateSchema
): Promise<string | null> {
  console.log("[resolveModelResref] appearanceField:", appearanceField, "hasField:", struct?.hasField?.(appearanceField));
  if (!appearanceField || !struct?.hasField?.(appearanceField)) return null;
  const appearanceVal = struct.getFieldByLabel(appearanceField).getValue();
  console.log("[resolveModelResref] appearanceVal:", appearanceVal);
  if (appearanceVal == null) return null;

  // Find the twoDA ref for this field
  let twoDARef = schema.categories
    .flatMap((c) => c.fields)
    .find((f) => f.field === appearanceField)?.twoDA;
  console.log("[resolveModelResref] twoDARef:", twoDARef);
  if (!twoDARef) return null;

  try {
    const buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes["2da"], twoDARef.table);
    if (!buffer) { console.log("[resolveModelResref] buffer empty"); return null; }
    const twoDA = new KotOR.TwoDAObject(buffer);
    const rowIndex = Number(appearanceVal);
    const row = twoDA.rows[rowIndex];
    console.log("[resolveModelResref] rowIndex:", rowIndex, "row:", !!row, "cols:", row ? Object.keys(row).slice(0,10) : []);
    if (!row) return null;
    const modelCol = twoDARef.modelColumn ?? "modelname";
    let raw = String(row[modelCol] ?? "").replace(/\0.*$/, "").trim();
    // 2DA uses "****" as the null sentinel — treat as not-found
    if (!raw || raw === "****") {
      // Fallback: for creature appearance.2da, try the "race" column
      if (twoDARef.table === "appearance" && row.hasOwnProperty?.("race")) {
        raw = String(row["race"] ?? "").replace(/\0.*$/, "").trim();
      }
      if (!raw || raw === "****") return null;
    }
    const resref = raw.toLowerCase();
    console.log("[resolveModelResref] modelCol:", modelCol, "raw:", row[modelCol], "resref:", resref);
    if (!resref) return null;
    return resref;
  } catch (e) {
    console.warn("Failed to resolve model from", twoDARef.table, e);
    return null;
  }
}

function SaveCharacterTemplate({ path, root }: { path: string; root: KotOR.GFFStruct }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const filename = path.split(/[\\/]/).pop();
  if (!filename || !/^[a-z0-9_]{1,16}\.utc$/i.test(filename)) return null;
  return <div className="grid gap-1 px-3 py-2 text-xs">
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={async () => {
      setBusy(true);
      setStatus("");
      try {
        const folder = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Save Character Template" });
        if (!folder?.path && !folder?.handle) return;
        const target: ExportTarget = folder.handle
          ? { type: "browser", handle: folder.handle as FileSystemDirectoryHandle }
          : { type: "electron", path: folder.path };
        const blueprint = await loadTemplateGFF(path);
        if (blueprint?.RootNode !== root) throw new Error("The character template changed before it could save.");
        if (await fileExists(filename, target) && !window.confirm(`Replace ${filename}?`)) return;
        await writeFile(filename, blueprint.getExportBuffer(), target);
        setStatus(`Saved ${filename}`);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
      }
    }}>Save Character Template…</Button>
    {status && <p role="status">{status}</p>}
  </div>;
}

interface Props {
  selection: ForgeSelection;
  schema: TemplateSchema;
}

export const TemplateEditor: React.FC<Props> = ({ selection, schema }) => {
  const playMode = useForgeStore(state => state.playMode);
  const data = selection.data as { type?: string; index?: number; path?: string; isArchiveEntry?: boolean };
  const object = data?.type && typeof data.index === "number" ? sceneObject(data.type, data.index) : undefined;
  const sharedTemplate = object?.blueprint.RootNode.getFields().length ? object.blueprint.RootNode : null;
  const [struct, setStruct] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dynOptionsMap, setDynOptionsMap] = useState<Record<string, DropdownOption[]>>({});
  const [modelResref, setModelResref] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      setDynOptionsMap({});
      setModelResref(null);

      const data = selection.data as any;

      let rootNode: any = null;
      let loadError: string | null = null;

      // Case 1: Archive entry — load via archive provider
      if (sharedTemplate) {
        rootNode = sharedTemplate;
      } else if (data?.isArchiveEntry === true) {
        try {
          const provider = getArchiveProvider();
          const buffer = await provider.readResource(data as ArchiveEntry);
          if (buffer && buffer.byteLength > 0) {
            const gff = new KotOR.GFFObject(buffer);
            rootNode = gff.RootNode;
          } else {
            loadError = "Empty resource";
          }
        } catch (e: any) {
          loadError = String(e?.message ?? e);
        }

      // Case 2: ModuleTree instance — load full blueprint via TemplateResRef
      } else if (data?.type && typeof data.index === "number") {
        const session = ModuleSession.current;
        const gitStruct = session?.getComponentStruct(data.type, data.index);
        if (gitStruct) {
          const templateResRef = gitStruct.getFieldByLabel?.("TemplateResRef")?.getValue?.() ??
            gitStruct.getFieldByLabel?.("ResRef")?.getValue?.();
          if (templateResRef) {
            const resType = templateKindToResType(data.type);
            if (resType) {
              // First try the module's own archive (it may have been opened
              // from a .mod/.rim that bundles template blueprints).
              const archive = session?.payload?.archive;
              const archiveRes = archive?.resources?.find?.(
                (r: any) => r.resType === resType && r.resRef?.toLowerCase?.() === templateResRef.toLowerCase()
              );
              if (archiveRes) {
                try {
                  const buf = await archive.getResourceBuffer(archiveRes);
                  if (buf && buf.byteLength > 0) {
                    const gff = new (KotOR as any).GFFObject(buf);
                    rootNode = gff.RootNode;
                  }
                } catch { /* fall through to ResourceLoader */ }
              }
              // Fall back to the global ResourceLoader (BIFs + loaded archives)
              if (!rootNode) {
                const gff = await loadTemplateByResRef(resType, templateResRef);
                rootNode = gff?.RootNode ?? null;
              }
              if (!rootNode) loadError = "Blueprint not found";
            }
          } else {
            rootNode = gitStruct;
          }
        }

      // Case 3: FileTree selection — load from path
      } else {
        const path = data?.path ?? selection.id;
        if (path) {
          const gff = await loadTemplateGFF(path);
          rootNode = gff?.RootNode ?? null;
          if (!gff) loadError = "Failed to load template file";
        } else {
          loadError = "No template data source";
        }
      }

      if (cancelled) return;

      setStruct(rootNode);
      if (loadError) setError(loadError);
      setLoading(false);

      // Load 2DA dynamic dropdown options
      if (rootNode) {
        const twoDAFields = schema.categories
          .flatMap((c) => c.fields)
          .filter((f) => f.twoDA);

        const entries = await Promise.all(
          twoDAFields.map(async (f) => {
            const opts = await loadTwoDAOptions(f.twoDA!);
            return [f.field, opts] as const;
          })
        );
        if (!cancelled) {
          setDynOptionsMap(Object.fromEntries(entries.filter(([, o]) => o.length > 0)));
        }

        // Resolve model resref
        if (schema.appearanceField) {
          const resref = await resolveModelResref(schema.appearanceField, rootNode, schema);
          if (!cancelled) setModelResref(resref);
        }
      }
    };

    load();
    return () => { cancelled = true; };
  }, [sharedTemplate, selection.id, selection.data, schema]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-4 text-xs text-muted-foreground">
        Loading template data…
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-3 text-xs text-muted-foreground">
        {error}
      </div>
    );
  }

  if (!struct) {
    return (
      <div className="p-3 text-xs text-muted-foreground">
        Template data not available. Select a template file from the game directory.
      </div>
    );
  }

  return (
    <>
      {sharedTemplate && <div className="px-3 py-2 text-xs text-muted-foreground">
        Template edits apply to all instances of this resource in the module.
      </div>}
      <fieldset disabled={playMode || (!!object && !sharedTemplate)}>
      {schema.kind === "creature" && typeof data?.index !== "number" && !data?.isArchiveEntry &&
        <SaveCharacterTemplate key={selection.id} path={data?.path ?? selection.id} root={struct} />}
      {schema.categories.map((cat) => {
        const hasFields = cat.fields.some(f => struct.hasField?.(f.field) ||
          (schema.kind === "creature" && (isCreatureList(f.field) || isCreatureItemList(f.field))));
        if (!hasFields) return null;
        return (
          <Section key={cat.id} title={cat.label} defaultOpen={cat.id === "identity"}>
            {cat.fields.map(def => {
              const onChange = sharedTemplate ? () => updateSceneTemplate(object) : undefined;
              if (schema.kind === "creature" && isCreatureList(def.field)) {
                return <CreatureListEditor key={`${struct.uuid}:${def.field}`} root={struct} name={def.field} onEdited={onChange} />;
              }
              if (schema.kind === "creature" && isCreatureItemList(def.field)) {
                return <CreatureItemsEditor key={`${struct.uuid}:${def.field}`} root={struct} name={def.field} onEdited={onChange} />;
              }
              if (!struct.hasField(def.field) || (sharedTemplate && ["TemplateResRef", "ResRef"].includes(def.field))) return null;
              return <FieldRow key={def.field} def={def} struct={struct} dynOptions={dynOptionsMap[def.field]} onChange={onChange} />;
            })}
          </Section>
        );
      })}
      </fieldset>
      <TemplateModelPreview struct={struct} modelResref={modelResref} schema={schema} />
    </>
  );
};
