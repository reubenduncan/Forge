import React, { useEffect, useMemo, useState } from "react";
import * as KotOR from "@/KotOR";
import { readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { LIPShapeLabels } from "@/apps/forge/data/LIPShapeLabels";
import { Button } from "@/apps/forge/ui/button";

const decoder = new TextDecoder();

function parseTalkTable(bytes: Uint8Array) {
  if (bytes.length < 20 || decoder.decode(bytes.subarray(0, 8)) !== "TLK V3.0") {
    throw new Error("Expected a KotOR TLK V3.0 file.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(12, true);
  const textOffset = view.getUint32(16, true);
  if (textOffset < 20 + count * 40 || textOffset > bytes.length) throw new Error("The TLK entry table is truncated.");
  const table = new KotOR.TLKObject();
  table.loadFromBuffer(bytes.byteOffset ? bytes.slice() : bytes);
  return table;
}

function parseLip(bytes: Uint8Array) {
  if (bytes.length < 16 || decoder.decode(bytes.subarray(0, 8)) !== "LIP V1.0") {
    throw new Error("Expected a KotOR LIP V1.0 file.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(12, true);
  const duration = view.getFloat32(8, true);
  if (count > Math.floor((bytes.length - 16) / 5)) throw new Error("The LIP keyframe table is truncated.");
  if (!Number.isFinite(duration) || duration < 0) throw new Error("The LIP duration is invalid.");
  return new KotOR.LIPObject(bytes.byteOffset ? bytes.slice() : bytes);
}

function useIndexedPreview<T>(entry: ResourceEntry, parse: (bytes: Uint8Array) => T) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    setError("");
    void readSelectedResource(entry).then(bytes => {
      if (!cancelled) setData(parse(bytes));
    }).catch(reason => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { cancelled = true; };
  }, [entry, parse]);
  return { data, error };
}

function PreviewStatus({ error, label }: { error: string; label: string }) {
  return error ? <p className="p-3 text-xs text-destructive" role="alert">{error}</p> :
    <p className="p-3 text-xs text-muted-foreground" role="status">Loading {label}…</p>;
}

const pageSize = 50;
const tableClass = "w-full text-left [&_td]:p-1 [&_th]:p-1 [&_tbody_tr]:border-t [&_tbody_tr]:border-border";

function TalkTable({ table }: { table: KotOR.TLKObject }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const matches = useMemo(() => {
    const search = query.trim().toLowerCase();
    return table.TLKStrings.flatMap((row, id) =>
      (!search || String(id) === search || row.Value.toLowerCase().includes(search) ||
        String(row.SoundResRef).toLowerCase().includes(search)) ? [id] : []);
  }, [query, table]);
  const start = page * pageSize;

  return <section className="grid gap-2 border-t border-border p-3 text-xs" aria-label="Talk table">
    <h2 className="font-semibold">Talk table</h2>
    <p className="text-muted-foreground">Language {table.LanguageID} · {table.StringCount.toLocaleString()} entries</p>
    <input className="min-w-0 rounded border border-border bg-background px-2 py-1"
      type="search" aria-label="Search talk table" placeholder="Search text, StrRef, or sound" value={query}
      onChange={event => { setQuery(event.target.value); setPage(0); }} />
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-auto text-muted-foreground" role="status">
        {matches.length ? `${(start + 1).toLocaleString()}–${Math.min(start + pageSize, matches.length).toLocaleString()} of ${matches.length.toLocaleString()}` : "No matching entries."}
      </span>
      <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button size="sm" variant="outline" disabled={start + pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
    <div className="overflow-auto">
      <table className={tableClass}>
        <thead><tr><th>StrRef</th><th>Text</th><th>Sound</th></tr></thead>
        <tbody>{matches.slice(start, start + pageSize).map(id => {
          const row = table.TLKStrings[id];
          return <tr key={id} className="align-top">
            <td className="font-mono">{id}</td>
            <td className="whitespace-pre-wrap break-words">{row.Value}</td>
            <td className="break-all font-mono">{row.SoundResRef}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

export function TalkTableInspector({ entry }: { entry: ResourceEntry }) {
  const { data, error } = useIndexedPreview(entry, parseTalkTable);
  return data ? <TalkTable table={data} /> : <PreviewStatus error={error} label="talk table" />;
}

function LipTimeline({ lip }: { lip: KotOR.LIPObject }) {
  const [time, setTime] = useState(0);
  const frames = useMemo(() => lip.keyframes.slice().sort((a, b) => a.time - b.time), [lip]);
  const selected = frames.findLastIndex(frame => frame.time <= time);
  const shapeLabel = (shape: number) => LIPShapeLabels[shape]?.trim() ?? "Unknown";

  return <section className="grid gap-2 border-t border-border p-3 text-xs" aria-label="Lip sync">
    <h2 className="font-semibold">Lip sync</h2>
    <p className="text-muted-foreground">{lip.duration.toFixed(3)} s · {frames.length} keyframes</p>
    <label className="grid gap-1">
      <span>{time.toFixed(3)} s{selected >= 0 && ` · ${shapeLabel(frames[selected].shape)}`}</span>
      <input type="range" aria-label="Lip sync time" min={0} max={lip.duration} step="any" value={time}
        disabled={!frames.length || !lip.duration} onChange={event => setTime(event.target.valueAsNumber)} />
    </label>
    <table className={tableClass}>
      <thead><tr><th>Time</th><th>Shape</th><th>Phoneme</th></tr></thead>
      <tbody>{frames.map((frame, index) => <tr key={frame.uuid} className={index === selected ? "bg-accent" : undefined}>
        <td><button type="button" className="tabular-nums hover:underline"
          onClick={() => setTime(Math.min(lip.duration, Math.max(0, frame.time)))}>{frame.time.toFixed(3)} s</button></td>
        <td className="font-mono">{frame.shape}</td><td>{shapeLabel(frame.shape)}</td>
      </tr>)}</tbody>
    </table>
  </section>;
}

export function LipResourceInspector({ entry }: { entry: ResourceEntry }) {
  const { data, error } = useIndexedPreview(entry, parseLip);
  return data ? <LipTimeline lip={data} /> : <PreviewStatus error={error} label="lip sync" />;
}
