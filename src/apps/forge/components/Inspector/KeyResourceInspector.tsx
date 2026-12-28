import React, { useEffect, useMemo, useState } from "react";
import { keyBifIndex, readKeyIndex } from "@/resource/keyIndex";
import { ResourceTypes } from "@/resource/ResourceTypes";
import { readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { Button } from "@/apps/forge/ui/button";

const pageSize = 50;
const fieldClass = "min-w-0 rounded border border-border bg-background px-2 py-1";
type KeyIndex = ReturnType<typeof readKeyIndex>;

function KeyIndexView({ index }: { index: KeyIndex }) {
  const [query, setQuery] = useState("");
  const [archive, setArchive] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [showArchives, setShowArchives] = useState(false);

  const { counts, types, rows } = useMemo(() => {
    const counts = new Map<number, number>();
    const types = new Map<number, string>();
    const archives = index.bifs.map(bif => bif.filename.replaceAll("\\", "/"));
    const rows = index.keys.map(key => {
      const bif = keyBifIndex(key.resId);
      counts.set(bif, (counts.get(bif) ?? 0) + 1);
      if (!types.has(key.resType)) types.set(key.resType, ResourceTypes.getKeyByValue(key.resType) ?? String(key.resType));
      const path = archives[bif] ?? `Missing BIF ${bif}`;
      const type = types.get(key.resType);
      const id = `0x${key.resId.toString(16).padStart(8, "0")}`;
      const filename = `${key.resRef}.${type}`;
      return { ...key, bif, path, id, filename, search: `${filename} ${path} ${id}`.toLowerCase() };
    });
    return { counts, types: [...types].sort((a, b) => a[1].localeCompare(b[1])), rows };
  }, [index]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase().replaceAll("\\", "/");
    return rows.filter(row => (!archive || row.bif === Number(archive)) &&
      (!kind || row.resType === Number(kind)) && row.search.includes(search));
  }, [rows, archive, kind, query]);
  const start = page * pageSize;

  return <section className="grid gap-2 border-t border-border p-3 text-xs" aria-label="KEY index">
    <h2 className="font-semibold">KEY index</h2>
    <p className="text-muted-foreground">
      {index.FileVersion.trim()} · {index.bifCount.toLocaleString()} BIF archives · {index.keyCount.toLocaleString()} resources
    </p>

    <div className="flex gap-1" role="group" aria-label="KEY tables">
      <Button size="sm" variant={showArchives ? "ghost" : "secondary"} aria-pressed={!showArchives}
        onClick={() => setShowArchives(false)}>Resources</Button>
      <Button size="sm" variant={showArchives ? "secondary" : "ghost"} aria-pressed={showArchives}
        onClick={() => setShowArchives(true)}>BIF archives</Button>
    </div>

    {showArchives ? <div className="overflow-auto">
      <table className="w-full text-left">
        <thead><tr><th className="p-1">Archive</th><th className="p-1">Resources</th><th className="p-1">Bytes</th></tr></thead>
        <tbody>{index.bifs.map((bif, id) => <tr key={id} className="border-t border-border">
          <td className="p-1"><button type="button" className="break-all text-left font-mono hover:underline"
            onClick={() => { setArchive(String(id)); setQuery(""); setKind(""); setPage(0); setShowArchives(false); }}>
            {bif.filename.replaceAll("\\", "/")}
          </button></td>
          <td className="p-1 tabular-nums">{(counts.get(id) ?? 0).toLocaleString()}</td>
          <td className="p-1 tabular-nums">{bif.fileSize.toLocaleString()}</td>
        </tr>)}</tbody>
      </table>
      {!index.bifs.length && <p className="p-1 text-muted-foreground">No BIF archives.</p>}
    </div> : <>
      <input className={fieldClass} type="search" aria-label="Search KEY resources" placeholder="Search resources"
        value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
      <div className="grid grid-cols-2 gap-1">
        <select className={fieldClass} aria-label="Filter by BIF archive" value={archive}
          onChange={event => { setArchive(event.target.value); setPage(0); }}>
          <option value="">All archives</option>
          {index.bifs.map((bif, id) => <option key={id} value={id}>{bif.filename.replaceAll("\\", "/")}</option>)}
        </select>
        <select className={fieldClass} aria-label="Filter by resource type" value={kind}
          onChange={event => { setKind(event.target.value); setPage(0); }}>
          <option value="">All types</option>
          {types.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-muted-foreground" role="status">
          {filtered.length ? `${(start + 1).toLocaleString()}–${Math.min(start + pageSize, filtered.length).toLocaleString()} of ${filtered.length.toLocaleString()}` : "No matching resources."}
        </span>
        <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button size="sm" variant="outline" disabled={start + pageSize >= filtered.length} onClick={() => setPage(page + 1)}>Next</Button>
      </div>
      <div className="overflow-auto">
        <table className="w-full text-left">
          <thead><tr><th className="p-1">Resource</th><th className="p-1">BIF</th><th className="p-1">ID</th></tr></thead>
          <tbody>{filtered.slice(start, start + pageSize).map((row, i) => <tr key={start + i} className="border-t border-border font-mono">
            <td className="break-all p-1">{row.filename}</td>
            <td className="break-all p-1">{row.path}</td>
            <td className="p-1">{row.id}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>;
}

export function KeyResourceInspector({ entry }: { entry: ResourceEntry }) {
  const [index, setIndex] = useState<KeyIndex>();
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setIndex(undefined);
    setError("");
    void readSelectedResource(entry).then(bytes => {
      if (!cancelled) setIndex(readKeyIndex(bytes));
    }).catch(reason => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { cancelled = true; };
  }, [entry]);

  if (error) return <p className="p-3 text-xs text-destructive" role="alert">{error}</p>;
  if (!index) return <p className="p-3 text-xs text-muted-foreground" role="status">Loading KEY index…</p>;
  return <KeyIndexView index={index} />;
}
