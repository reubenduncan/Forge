import { showToast } from "@/apps/common/notifications/toast";
import { gameAssetResref, useAssetBranch, useAssetBrowser, type GameAsset } from "@/apps/forge/components/Assets/AssetBrowserContext";
import { importProjectModule } from "@/apps/forge/project/projectWorkflow";
import { canPlaceAsset, dragSceneAsset } from "@/apps/forge/scene/sceneAssetDrop";
import React, { useEffect, useState } from "react";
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
import { mapExtToSelectionKind, moduleArchiveSource, isArchiveContainer } from "@/apps/forge/fs/resourceKinds";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import { GameFileExtractionMenu, useGameFileExtractionMenu } from "./GameFileExtractionMenu";

const ROW = "flex items-center gap-1 h-6 px-1 text-xs cursor-pointer select-none rounded-sm hover:bg-accent/60";

interface NodeProps {
  entry: FsEntry;
  depth: number;
  refresh?: number;
}

function FileRow({ entry, depth }: { entry: GameAsset; depth: number }) {
  const browser = useAssetBrowser();
  const selected = useForgeStore(state => state.selection?.id === entry.path);
  const setSelection = useForgeStore(state => state.setSelection);
  const openExtractionMenu = useGameFileExtractionMenu();
  if (browser.gamePaths && !browser.gamePaths.has(entry.path)) return null;
  const icon = <><span className="w-3.5" />
    <FileIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{entry.name}</span></>;
  const style = { paddingLeft: depth * 12 + 8 };
  if (browser.onPick) {
    if (!browser.canPickGame?.(entry)) return null;
    const resref = gameAssetResref(entry);
    const current = browser.currentResref === resref;
    return <button type="button" className={cn(ROW, "w-full text-left", current && "bg-accent")} style={style} title={entry.path}
      disabled={browser.disabled} aria-current={current || undefined}
      onClick={() => browser.onPick({ source: "game", resref, resource: entry })}>{icon}</button>;
  }
  const resource = "archivePath" in entry ? { ...entry, isArchiveEntry: true } : entry;
  const select = (inspectorOnly: boolean) => setSelection({
    kind: mapExtToSelectionKind(entry.ext), id: entry.path, label: entry.name, data: resource, inspectorOnly,
  });
  return <div className={cn(ROW, selected && "bg-accent text-accent-foreground")} style={style} title={entry.path}
    onClick={() => select(true)} onDoubleClick={() => select(false)}
    onContextMenu={event => openExtractionMenu(event, resource)}
    draggable={canPlaceAsset(entry)} onDragStart={event => dragSceneAsset(event.dataTransfer, entry)}>{icon}</div>;
}

const DirRow: React.FC<NodeProps> = ({ entry, depth, refresh }) => {
  const browser = useAssetBrowser();
  const [open, toggle] = useAssetBranch(false, browser.expandGame);
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    getFileSystemProvider().listDir(entry.path).then(result => {
      if (!cancelled) setListing(result);
    }).catch(error => {
      if (cancelled) return;
      console.error("FileTree: failed to list", entry.path, error);
      setListing({ dirs: [], files: [] });
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [open, entry.path, refresh]);


  return (
    <>
      <button type="button" aria-expanded={open}
        className={cn(ROW, "w-full text-left")}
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
      </button>
      {open && listing && (
        <>
          {listing.dirs.filter(d => !browser.gamePaths || browser.gamePaths.has(d.path)).map((d) => (
            <DirRow key={d.path} entry={d} depth={depth + 1} refresh={refresh} />
          ))}
          {listing.files.filter(f => !browser.gamePaths || browser.gamePaths.has(f.path)).map((f) =>
            isArchiveContainer(f.ext) ? (
              <ArchiveRow key={f.path} entry={f} depth={depth + 1} refresh={refresh} />
            ) : (
              <FileRow key={f.path} entry={f} depth={depth + 1} />
            )
          )}
        </>
      )}
    </>
  );
};

const ArchiveRow: React.FC<NodeProps> = ({ entry, depth, refresh }) => {
  const browser = useAssetBrowser();
  const [open, toggle] = useAssetBranch(false, browser.expandGame);
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const archiveRevision = React.useRef(refresh);
  const [loading, setLoading] = useState(false);
  const selection = useForgeStore((s) => s.selection);
  const setSelection = useForgeStore((s) => s.setSelection);
  const openExtractionMenu = useGameFileExtractionMenu();

  const module = moduleArchiveSource(entry);
  const ext = entry.ext.toLowerCase();
  const archiveType = ext === "bif" ? "bif" : ext === "erf" ? "erf" : ext === "mod" ? "mod" : "rim";

  useEffect(() => {
    if (!open) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const refreshArchive = archiveRevision.current !== refresh;
    archiveRevision.current = refresh;
    getArchiveProvider().listContents(entry.path, archiveType, refreshArchive).then(result => {
      if (cancelled) return;
      setEntries(result);
    }).catch(error => {
      if (cancelled) return;
      console.error("FileTree: failed to list archive", entry.path, error);
      setEntries([]);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [open, entry.path, archiveType, refresh]);


  const handleChevronClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggle();
  };

  const openModule = () => {
    if (!module) return;
    void importProjectModule(module)
      .catch(error => showToast(error, { kind: "error" }));
  };
  const selected = selection?.id === entry.path;

  return (
    <>
      <div
        className={cn(ROW, selected && "bg-accent text-accent-foreground")}
        style={{ paddingLeft: depth * 12 + 8 }}
        onClick={() => browser.onPick ? toggle() : setSelection({ kind: "resource", id: entry.path, label: entry.name, data: entry, inspectorOnly: true })}
        onDoubleClick={browser.onPick ? undefined : openModule}
        onContextMenu={browser.onPick ? undefined : event => openExtractionMenu(event, entry)}
        title={entry.path}
      >
        <button type="button" aria-label={`${open ? "Collapse" : "Expand"} ${entry.name}`} aria-expanded={open}
          onClick={handleChevronClick} onDoubleClick={event => event.stopPropagation()} className="flex items-center">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
        {module ? (
          <Package className="h-3.5 w-3.5 shrink-0 text-primary" />
        ) : (
          <Archive className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="truncate">{entry.name}</span>
        {loading && <Loader2 className="ml-auto h-3 w-3 animate-spin text-muted-foreground" />}
      </div>
      {open && entries?.filter(entry => (!browser.gamePaths || browser.gamePaths.has(entry.path)) &&
        (!browser.onPick || browser.canPickGame?.(entry))).map(entry => (
        <FileRow key={entry.path} entry={entry} depth={depth + 1} />
      ))}
    </>
  );
};

/** Lazy game-directory file tree rooted at the configured game folder. */
export const FileTree: React.FC<{ refresh: number }> = ({ refresh }) => {
  const browser = useAssetBrowser();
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
  }, [refresh]);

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
    <GameFileExtractionMenu>
      <div className="py-1">
        {browser.gamePaths?.size === 0 && <p className="p-2 text-xs text-muted-foreground">No matching game files.</p>}
        {listing.dirs.filter(d => !browser.gamePaths || browser.gamePaths.has(d.path)).map((d) => (
          <DirRow key={d.path} entry={d} depth={0} refresh={refresh} />
        ))}
        {listing.files.filter(f => !browser.gamePaths || browser.gamePaths.has(f.path)).map((f) =>
          isArchiveContainer(f.ext) ? (
            <ArchiveRow key={f.path} entry={f} depth={0} refresh={refresh} />
          ) : (
            <FileRow key={f.path} entry={f} depth={0} />
          )
        )}
      </div>
    </GameFileExtractionMenu>
  );
};
