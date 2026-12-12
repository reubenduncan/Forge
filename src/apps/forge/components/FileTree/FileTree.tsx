import { canPlaceAsset, dragSceneAsset } from "@/apps/forge/scene/sceneAssetDrop";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  File as FileIcon,
  Package,
  Archive,
  Loader2,
} from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import { DirListing, FsEntry } from "@/apps/forge/fs/fileTree";
import { getFileSystemProvider } from "@/apps/forge/fs/provider";
import { getArchiveProvider } from "@/apps/forge/fs/archiveProvider";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { mapExtToSelectionKind, isModuleContainer, isArchiveContainer } from "@/apps/forge/fs/resourceKinds";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";

const ROW = "flex items-center gap-1 h-6 px-1 text-xs cursor-pointer select-none rounded-sm hover:bg-accent/60";

interface NodeProps {
  entry: FsEntry;
  depth: number;
}

const FileRow: React.FC<NodeProps> = ({ entry, depth }) => {
  const selection = useForgeStore((s) => s.selection);
  const setSelection = useForgeStore((s) => s.setSelection);
  const setOpenModule = useForgeStore((s) => s.setOpenModule);

  const isModule = isModuleContainer(entry.ext) && !/_s\.rim$/i.test(entry.name);
  const selected = selection?.id === entry.path;

  const onClick = () => {
    if (isModule) {
      const active = useForgeStore.getState().openModule;
      if (active?.path === entry.path) {
        setSelection({ kind: "module", id: entry.path, label: active.name });
        return;
      }
      if (ModuleSession.current?.dirty && !window.confirm("Open another module and discard unsaved scene edits?")) return;
      const name = entry.name.replace(/\.[^.]+$/, "");
      setOpenModule({
        path: entry.path,
        name,
        container: entry.ext === "rim" ? "rim" : "mod",
      });
      setSelection({ kind: "module", id: entry.path, label: name });
    } else {
      setSelection({
        kind: mapExtToSelectionKind(entry.ext),
        id: entry.path,
        label: entry.name,
        data: entry,
      });
    }
  };

  return (
    <div
      className={cn(ROW, selected && "bg-accent text-accent-foreground")}
      style={{ paddingLeft: depth * 12 + 8 }}
      onClick={onClick}
      draggable={canPlaceAsset(entry)}
      onDragStart={event => dragSceneAsset(event.dataTransfer, entry)}
      title={entry.path}
    >
      <span className="w-3.5" />
      {isModule ? (
        <Package className="h-3.5 w-3.5 shrink-0 text-primary" />
      ) : (
        <FileIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className="truncate">{entry.name}</span>
    </div>
  );
};

const DirRow: React.FC<NodeProps> = ({ entry, depth }) => {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(false);

  const toggle = useCallback(async () => {
    const next = !open;
    setOpen(next);
    if (next && !listing && !loading) {
      setLoading(true);
      try {
        const result = await getFileSystemProvider().listDir(entry.path);
        setListing(result);
      } catch (e) {
        console.error("FileTree: failed to list", entry.path, e);
        setListing({ dirs: [], files: [] });
      } finally {
        setLoading(false);
      }
    }
  }, [open, listing, loading, entry.path]);

  return (
    <>
      <div
        className={cn(ROW)}
        style={{ paddingLeft: depth * 12 + 8 }}
        onClick={toggle}
        title={entry.path}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        {open ? (
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
        ) : (
          <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="truncate">{entry.name}</span>
        {loading && <Loader2 className="ml-auto h-3 w-3 animate-spin text-muted-foreground" />}
      </div>
      {open && listing && (
        <>
          {listing.dirs.map((d) => (
            <DirRow key={d.path} entry={d} depth={depth + 1} />
          ))}
          {listing.files.map((f) =>
            isArchiveContainer(f.ext) ? (
              <ArchiveRow key={f.path} entry={f} depth={depth + 1} />
            ) : (
              <FileRow key={f.path} entry={f} depth={depth + 1} />
            )
          )}
        </>
      )}
    </>
  );
};

const ArchiveRow: React.FC<NodeProps> = ({ entry, depth }) => {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const selection = useForgeStore((s) => s.selection);
  const setSelection = useForgeStore((s) => s.setSelection);
  const setOpenModule = useForgeStore((s) => s.setOpenModule);

  const isModule = isModuleContainer(entry.ext) && !/_s\.rim$/i.test(entry.name);
  const ext = entry.ext.toLowerCase();
  const archiveType = ext === "bif" ? "bif" : ext === "erf" ? "erf" : ext === "mod" ? "mod" : "rim";

  const toggle = useCallback(async () => {
    const next = !open;
    setOpen(next);
    if (next && !entries && !loading) {
      setLoading(true);
      try {
        const result = await getArchiveProvider().listContents(entry.path, archiveType);
        setEntries(result);
      } catch (e) {
        console.error("FileTree: failed to list archive", entry.path, e);
        setEntries([]);
      } finally {
        setLoading(false);
      }
    }
  }, [open, entries, loading, entry.path, archiveType]);

  const handleChevronClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggle();
  };

  const handleRowClick = () => {
    if (isModule) {
      const active = useForgeStore.getState().openModule;
      if (active?.path === entry.path) {
        setSelection({ kind: "module", id: entry.path, label: active.name });
        return;
      }
      if (ModuleSession.current?.dirty && !window.confirm("Open another module and discard unsaved scene edits?")) return;
      const name = entry.name.replace(/\.[^.]+$/, "");
      setOpenModule({
        path: entry.path,
        name,
        container: entry.ext === "rim" ? "rim" : "mod",
      });
      setSelection({ kind: "module", id: entry.path, label: name });
    } else {
      toggle();
    }
  };

  const handleEntryClick = (archiveEntry: ArchiveEntry) => {
    setSelection({
      kind: mapExtToSelectionKind(archiveEntry.ext),
      id: archiveEntry.path,
      label: archiveEntry.name,
      data: { ...archiveEntry, isArchiveEntry: true },
    });
  };

  const selected = !isModule && selection?.id === entry.path;

  return (
    <>
      <div
        className={cn(ROW, selected && "bg-accent text-accent-foreground")}
        style={{ paddingLeft: depth * 12 + 8 }}
        onClick={handleRowClick}
        title={entry.path}
      >
        <span onClick={handleChevronClick} className="flex items-center">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
        </span>
        {isModule ? (
          <Package className="h-3.5 w-3.5 shrink-0 text-primary" />
        ) : (
          <Archive className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="truncate">{entry.name}</span>
        {loading && <Loader2 className="ml-auto h-3 w-3 animate-spin text-muted-foreground" />}
      </div>
      {open && entries && (
        <>
          {entries.map((ae) => {
            const entrySelected = selection?.id === ae.path;
            return (
              <div
                key={ae.path}
                className={cn(ROW, entrySelected && "bg-accent text-accent-foreground")}
                style={{ paddingLeft: (depth + 1) * 12 + 8 }}
                onClick={() => handleEntryClick(ae)}
                draggable={canPlaceAsset(ae)}
                onDragStart={event => dragSceneAsset(event.dataTransfer, ae)}
                title={ae.path}
              >
                <span className="w-3.5" />
                <FileIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{ae.name}</span>
              </div>
            );
          })}
        </>
      )}
    </>
  );
};

/** Lazy game-directory file tree rooted at the configured game folder. */
export const FileTree: React.FC = () => {
  const gameDir = useForgeStore((s) => s.gameDir);
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFileSystemProvider()
      .listDir("")
      .then((result) => {
        if (!cancelled) setListing(result);
      })
      .catch((e) => {
        console.error("FileTree: failed to list root", e);
        if (!cancelled) setError("Failed to read game directory.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gameDir]);

  if (loading && !listing) {
    return (
      <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading game files…
      </div>
    );
  }

  if (error) {
    return <div className="p-3 text-xs text-destructive">{error}</div>;
  }

  if (!listing || (!listing.dirs.length && !listing.files.length)) {
    return (
      <div className="p-3 text-xs text-muted-foreground">
        No files found in the game directory.
      </div>
    );
  }

  return (
    <div className="py-1">
      {listing.dirs.map((d) => (
        <DirRow key={d.path} entry={d} depth={0} />
      ))}
      {listing.files.map((f) =>
        isArchiveContainer(f.ext) ? (
          <ArchiveRow key={f.path} entry={f} depth={0} />
        ) : (
          <FileRow key={f.path} entry={f} depth={0} />
        )
      )}
    </div>
  );
};
