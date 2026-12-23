import { ProjectSession } from "@/apps/forge/project/projectData";
import { saveGlobalAsset } from "@/apps/forge/project/projectWorkflow";
import { updateModuleResource } from "@/apps/forge/module/moduleAssets";
import { ResourceTypes } from "@/resource/ResourceTypes";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { DataGrid, renderTextEditor, type Column, type RowsChangeData } from "react-data-grid";
import "react-data-grid/lib/styles.css";
import { TwoDAObject } from "@/resource/TwoDAObject";
import { Button } from "@/apps/forge/ui/button";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";

export interface TwoDASource {
  id: string;
  name: string;
  read: () => Promise<Uint8Array>;
}

type GridRow = Record<string, string | number> & { __index: number; __rowlabel: string };
type TableDocument = { columns: string[]; rows: GridRow[]; dirty: boolean };
const cellDefault = "****";
const inputClass = "rounded border border-border bg-background px-2 py-1 text-xs";

export function TwoDAEditor({ source, open }: { source?: TwoDASource; open: (file: TwoDASource) => void }) {
  const [table, setTable] = useState<TableDocument>();
  const documents = useRef(new Map<string, TableDocument>());
  const input = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const activeSource = useRef(source);
  activeSource.current = source;
  const [query, setQuery] = useState("");
  const [selectedRow, setSelectedRow] = useState<number>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setTable(undefined);
    setSelectedRow(undefined);
    setQuery("");
    setError("");
    setStatus("");
    setLoading(false);
    if (!source) return;
    const cached = documents.current.get(source.id);
    if (cached) {
      setTable(cached);
      return;
    }

    setLoading(true);
    setStatus("Loading table…");
    void source.read().then(bytes => {
      if (!active) return;
      if (!bytes || bytes.length < 14 || new TextDecoder().decode(bytes.subarray(0, 8)) !== "2DA V2.b") {
        throw new Error("Expected a KotOR binary 2DA V2.b file.");
      }
      const parsed = new TwoDAObject(bytes);
      const document = { columns: parsed.columns, rows: Object.values(parsed.rows) as GridRow[], dirty: false };
      documents.current.set(source.id, document);
      setTable(document);
      setStatus("");
    }).catch(reason => {
      if (active) {
        setStatus("");
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [source]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if ([...documents.current.values()].some(document => document.dirty)) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const columns = useMemo<Column<GridRow>[]>(() => (table?.columns ?? []).map(key => ({
    key,
    name: key === "__rowlabel" ? "Row label" : key,
    frozen: key === "__rowlabel",
    resizable: true,
    minWidth: 82,
    renderEditCell: saving ? undefined : renderTextEditor,
  })), [table?.columns, saving]);
  const rows = useMemo(() => {
    if (!table) return [];
    const search = query.trim().toLowerCase();
    if (!search) return table.rows;
    return table.rows.filter(row => table.columns.some(column => String(row[column]).toLowerCase().includes(search)));
  }, [table, query]);

  const updateModuleTable = (document: TableDocument) => {
    if (!source?.id.startsWith("module-asset:")) return;
    const table = new TwoDAObject();
    table.columns = document.columns;
    table.rows = document.rows;
    updateModuleResource(source.name.replace(/\.2da$/i, "").toLowerCase(), ResourceTypes["2da"], table.toExportBuffer());
  };

  const update = (next: GridRow[]) => {
    const document = { ...table, rows: next, dirty: true };
    try { updateModuleTable(document); }
    catch (reason) { setError(String(reason)); return; }
    documents.current.set(source.id, document);
    setTable(document);
    setError("");
    setStatus("");
  };

  const editCells = (next: GridRow[], { indexes, column }: RowsChangeData<GridRow>) => {
    const replacements = new Map<number, GridRow>();
    const key = column.key;
    for (const index of indexes) {
      const row = next[index];
      const value = String(row[key] ?? "");
      if (/[^\x01-\xff]|[\r\n]/.test(value) || (key === "__rowlabel" && (!value.trim() || value.includes("\t")))) {
        setError("Use single-line 2DA text. Row labels must be nonempty and contain no tabs.");
        return;
      }
      replacements.set(row.__index, { ...row, [key]: value || cellDefault });
    }
    if (replacements.size) update(table.rows.map(row => replacements.get(row.__index) ?? row));
  };

  const addRow = (copy?: GridRow) => {
    const index = table.rows.reduce((next, row) => Math.max(next, row.__index + 1), 0);
    const labels = new Set(table.rows.map(row => row.__rowlabel));
    let label = index;
    while (labels.has(String(label))) label++;
    const cells = Object.fromEntries(table.columns.map(column => [column, copy?.[column] ?? cellDefault]));
    update([...table.rows, { ...cells, __index: index, __rowlabel: String(label) }]);
    setQuery("");
  };

  const importCsv = async (file: File) => {
    if (saving || loading) return;
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const csv = await file.text();
      if (activeSource.current !== source) return;
      const parsed = TwoDAObject.fromCSV(csv);
      if (table && !window.confirm(`Replace the table in ${source.name} with the CSV contents?`)) return;
      const document = { columns: parsed.columns, rows: Object.values(parsed.rows) as GridRow[], dirty: true };
      if (!source) {
        const id = crypto.randomUUID();
        documents.current.set(id, document);
        open({
          id,
          name: file.name.replace(/\.csv$/i, "") + ".2da",
          read: async () => parsed.toExportBuffer(),
        });
      } else {
        updateModuleTable(document);
        documents.current.set(source.id, document);
        setTable(document);
        setSelectedRow(undefined);
        setQuery("");
        setStatus(`Imported ${document.rows.length} ${document.rows.length === 1 ? "row" : "rows"} from CSV.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  const save = async (format: "2da" | "csv") => {
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const result = new TwoDAObject();
      result.columns = table.columns;
      result.rows = table.rows;
      const bytes = format === "csv" ? new TextEncoder().encode(result.toCSV()) : result.toExportBuffer();
      if (!bytes.length) throw new Error("The table could not be encoded as a binary 2DA.");
      if (format === "2da" && ProjectSession.current) {
        const resref = source.name.replace(/\.2da$/i, "").toLowerCase();
        if (source.id.startsWith("module-asset:")) updateModuleResource(resref, ResourceTypes["2da"], bytes);
        else await saveGlobalAsset(resref, ResourceTypes["2da"], bytes);
        const saved = { ...table, dirty: false };
        documents.current.set(source.id, saved);
        setTable(current => current === table ? saved : current);
        setStatus("Table saved to project.");
        return;
      }
      const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: format === "csv" ? "Export CSV" : "Save 2DA File" });
      if (!directory?.path && !directory?.handle) return;
      const target: ExportTarget = directory.handle
        ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
        : { type: "electron", path: directory.path };
      const basename = source.name.replace(/\.2da$/i, "").replace(/[^a-z0-9_]/gi, "_").slice(0, 16);
      const filename = `${basename || "table"}.${format}`;
      if (await fileExists(filename, target) && !window.confirm(`Replace ${filename}?`)) return;
      await writeFile(filename, bytes, target);
      if (format === "2da") {
        const saved = { ...table, dirty: false };
        documents.current.set(source.id, saved);
        setTable(current => current === table ? saved : current);
      }
      setStatus(`Saved ${filename}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };
  const selected = rows.find(row => row.__index === selectedRow);

  return <div className="flex h-full min-h-0 min-w-0 flex-col bg-panel">
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-2 text-xs">
      <Button size="sm" variant="outline" disabled={saving} onClick={() => input.current?.click()}>Open 2DA…</Button>
      <input ref={input} type="file" accept=".2da" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) open({ id: crypto.randomUUID(), name: file.name, read: async () => new Uint8Array(await file.arrayBuffer()) });
      }} />
      <Button size="sm" variant="outline" disabled={saving || loading} onClick={() => csvInput.current?.click()}>Import CSV…</Button>
      <input ref={csvInput} type="file" accept=".csv,text/csv" aria-label="Select CSV file" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void importCsv(file);
      }} />
      {table && <>
        <span className="font-semibold">{source.name}{table.dirty ? " *" : ""}</span>
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void save("2da")}>{ProjectSession.current ? "Save 2DA" : "Save 2DA As…"}</Button>
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void save("csv")}>Export CSV…</Button>
        <Button size="sm" variant="outline" disabled={saving} onClick={() => addRow()}>Add Row</Button>
        <Button size="sm" variant="outline" disabled={!selected || saving} onClick={() => addRow(selected)}>Duplicate Row</Button>
        <Button size="sm" variant="outline" disabled={!selected || saving} onClick={() => {
          if (!window.confirm(`Remove row "${selected.__rowlabel}"? Row positions after it will shift.`)) return;
          update(table.rows.filter(row => row !== selected));
          setSelectedRow(undefined);
        }}>Remove Row</Button>
        <input className={inputClass} aria-label="Filter 2DA rows" placeholder="Filter rows" value={query}
          onChange={event => {
            setQuery(event.currentTarget.value);
            setSelectedRow(undefined);
          }} />
      </>}
    </div>
    {status && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">{status}</p>}
    {error && <p role="alert" className="px-3 py-1 text-xs text-destructive">{error}</p>}
    {!source && <p className="p-3 text-xs text-muted-foreground">Select a .2da resource, open a table file, or import a CSV.</p>}
    {table && <DataGrid
      key={source.id}
      aria-label="2DA table"
      className="rdg-dark min-h-0 min-w-0 flex-1 font-mono text-xs [--rdg-background-color:var(--background)] [--rdg-border-color:var(--border)] [--rdg-header-background-color:var(--panel)]"
      style={{ blockSize: "auto" }}
      columns={columns}
      rows={rows}
      rowHeight={25}
      headerRowHeight={30}
      getRowKey={row => row.__index}
      onActivePositionChange={({ row }) => setSelectedRow(row?.__index)}
      onRowsChange={saving ? undefined : editCells}
    />}
  </div>;
}
