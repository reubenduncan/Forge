import React, { useEffect, useMemo, useState } from "react";
import { FileSearch, FolderOpen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/apps/forge/ui/dialog";
import { Button } from "@/apps/forge/ui/button";
import { ProjectSession, refreshResourceIndex, type IndexedResource } from "@/apps/forge/project/projectData";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { cn } from "@/apps/forge/ui/lib/utils";

export const placeableExtensions = ["utc", "utp", "utd", "uti", "utt", "ute", "utw", "uts", "utm", "mdl"];

export function referenceExtensions(field: string): string[] | undefined {
  if (/^conversation$|^dialog(?:ue)?$|^dialogresref$/i.test(field)) return ["dlg"];
  if (/^(on|script|mod_on)|^active2?$|^endconver/i.test(field)) return ["nss", "ncs"];
  if (/sound|vo_resref|voice/i.test(field)) return ["wav", "bmu"];
  if (/inventoryres|equippedres|itemresref/i.test(field)) return ["uti"];
  if (/texture/i.test(field)) return ["tga", "tpc"];
  if (/model/i.test(field)) return ["mdl"];
  return undefined;
}

interface PickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (resource: IndexedResource) => void | Promise<void>;
  extensions?: readonly string[];
  title?: string;
  referenceOnly?: boolean;
  placement?: boolean;
  value?: string;
}

export function ResourcePicker({ open, onOpenChange, onSelect, extensions, title = "Select Project Resource", referenceOnly, placement, value }: PickerProps) {
  const project = ProjectSession.current;
  const module = useForgeStore(state => state.openModule?.name);
  const [files, setFiles] = useState<IndexedResource[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    let active = true;
    setSearch("");
    setFilter("");
    setSelected("");
    setError("");
    setLoading(true);
    void refreshResourceIndex(project).then(() => {
      if (!active) return;
      const result = [...project.resourceFiles.values()].filter(file =>
        (!extensions || extensions.includes(file.ext)) &&
        (!referenceOnly || !file.module || file.module === module) &&
        (!placement || file.ext !== "mdl" || ["mdx", "wok"].every(ext =>
          !![...project.resourceFiles.values()].find(candidate => candidate.resref === file.resref &&
            candidate.ext === ext && (candidate.module === file.module || !candidate.module))))
      ).sort((a, b) => a.file.localeCompare(b.file));
      setFiles(result);
      setSelected(result.find(file => file.resref === value)?.file ?? "");
    }).catch(reason => { if (active) setError(String(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, project, module, referenceOnly, placement, extensions?.join(","), value]);

  const types = useMemo(() => [...new Set(files.map(file => file.ext))].sort(), [files]);
  const visible = files.filter(file => (!filter || file.ext === filter) &&
    file.file.toLowerCase().includes(search.trim().toLowerCase()));
  const current = visible.find(file => file.file === selected);
  const choose = async (resource: IndexedResource) => {
    setChoosing(true);
    setError("");
    try { await onSelect(resource); onOpenChange(false); }
    catch (reason) { setError(String(reason)); }
    finally { setChoosing(false); }
  };

  return <Dialog open={open} onOpenChange={value => { if (!choosing) onOpenChange(value); }}>
    {open && <DialogContent className="max-w-2xl">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>Select a resource by name or project-relative path.</DialogDescription>
      <div className="flex gap-2">
        <input autoFocus aria-label="Search project resources" placeholder="Search resources…"
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-sm"
          value={search} onChange={event => setSearch(event.target.value)} />
        <select aria-label="Resource type" className="rounded border border-border bg-background px-2 text-xs"
          value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">All types</option>
          {types.map(type => <option key={type} value={type}>{type.toUpperCase()}</option>)}
        </select>
      </div>
      <div role="listbox" aria-label="Project resources" className="h-72 overflow-auto rounded border border-border">
        {loading && <p className="p-3 text-xs text-muted-foreground">Loading project resources…</p>}
        {!loading && !visible.length && <p className="p-3 text-xs text-muted-foreground">No matching resources.</p>}
        {visible.map(file => <button type="button" key={file.file} role="option" aria-selected={file.file === selected}
          title={file.file} className={cn("flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent/60",
            file.file === selected && "bg-accent")}
          disabled={choosing} onClick={() => setSelected(file.file)} onDoubleClick={() => void choose(file)}>
          <FolderOpen size={14} className="shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1"><div className="truncate font-medium">{file.resref}.{file.ext}</div>
            <div className="truncate text-muted-foreground">{file.file}</div></div>
          <span className="shrink-0 text-muted-foreground">{file.module ?? "Shared"}</span>
        </button>)}
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={choosing} onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" disabled={!current || choosing} onClick={() => void choose(current)}>Select</Button>
      </div>
    </DialogContent>}
  </Dialog>;
}

export function ResRefPickerButton({ field, value, extensions, onSelect, disabled }: {
  field: string; value?: string; extensions?: readonly string[]; onSelect: (resref: string) => void | Promise<void>; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const project = useForgeStore(state => state.projectPath);
  const playMode = useForgeStore(state => state.playMode || state.projectBusy);
  if (!project) return null;
  return <>
    <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6 shrink-0 [&_svg]:size-3.5"
      title={`Pick ${field} resource`} aria-label={`Pick ${field} resource`} disabled={disabled || playMode}
      onClick={() => setOpen(true)}><FileSearch /></Button>
    <ResourcePicker open={open} onOpenChange={setOpen} title={`Select ${field} resource`}
      extensions={extensions ?? referenceExtensions(field)} value={value} referenceOnly
      onSelect={resource => onSelect(resource.resref)} />
  </>;
}
