import { ResizablePanel, ResizablePanelGroup, ResizableHandle } from "@/apps/forge/ui/resizable";
import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { ProjectSession, type IndexedResource } from "@/apps/forge/project/projectData";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { isPreviewMode } from "@/apps/forge/fs/provider";
import { indexGameAssets, indexProjectAssets, invalidateGameAssetIndex, matchAssetPaths } from "@/apps/forge/fs/assetSearchIndex";
import { ProjectFilesPanel } from "@/apps/forge/components/shell/panels/ProjectFilesPanel";
import { FileTreePanel } from "@/apps/forge/components/shell/panels/FileTreePanel";
import { AssetBrowserContext, gameAssetResref, type AssetChoice, type GameAsset } from "./AssetBrowserContext";

const assetTypes = [
  { label: "Modules and archives", extensions: ["module", "mod", "rim", "erf", "bif", "key"] },
  { label: "Characters", extensions: ["utc"] },
  { label: "Placeables", extensions: ["utp"] },
  { label: "Doors", extensions: ["utd"] },
  { label: "Items", extensions: ["uti"] },
  { label: "Triggers and encounters", extensions: ["utt", "ute"] },
  { label: "Waypoints and stores", extensions: ["utw", "utm"] },
  { label: "Models", extensions: ["mdl", "mdx"] },
  { label: "Walkmeshes", extensions: ["wok", "pwk", "dwk"] },
  { label: "Textures", extensions: ["tpc", "tga", "dds", "txi", "png", "jpg", "jpeg"] },
  { label: "Sounds", extensions: ["uts", "wav", "mp3", "bmu"] },
  { label: "Scripts", extensions: ["nss", "ncs"] },
  { label: "Dialogues", extensions: ["dlg", "lip"] },
  { label: "Journals", extensions: ["jrl"] },
  { label: "Tables", extensions: ["2da", "tlk"] },
  { label: "Area data", extensions: ["are", "git", "ifo", "lyt", "vis", "pth"] },
  { label: "Text and JSON", extensions: ["txt", "md", "json", "yaml", "yml", "csv", "ink"] },
];

type SearchEntries = Awaited<ReturnType<typeof indexGameAssets>>;

export function AssetBrowser({ extensions, onPick, acceptProject, disabled, currentResref }: {
  extensions?: readonly string[];
  onPick?: (choice: AssetChoice) => void;
  acceptProject?: (asset: IndexedResource) => boolean;
  disabled?: boolean;
  currentResref?: string;
} = {}) {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const [type, setType] = useState("");
  const [gameRevision, setGameRevision] = useState(0);
  const [gameFiles, setGameFiles] = useState<SearchEntries>();
  const [projectFiles, setProjectFiles] = useState<SearchEntries>();
  const [error, setError] = useState("");
  const projectPath = useForgeStore(state => state.projectPath);
  const projectRevision = useForgeStore(state => state.projectRevision);
  const gameDir = useForgeStore(state => state.gameDir);
  const gameKey = useForgeStore(state => state.gameKey);
  const project = ProjectSession.current;
  const gameAvailable = !!gameDir || isPreviewMode();
  const filtered = !!(search || type);

  useEffect(() => {
    setGameFiles(undefined);
    if (!filtered || !gameAvailable) return;
    let current = true;
    void indexGameAssets(`${gameKey}:${gameDir ?? "preview"}`, gameRevision > 0).then(files => {
      if (current) setGameFiles(files);
    }).catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [filtered, gameAvailable, gameDir, gameKey, gameRevision]);

  useEffect(() => {
    setProjectFiles(undefined);
    if (!filtered || !project) return;
    const controller = new AbortController();
    void indexProjectAssets(project, controller.signal).then(files => {
      if (!controller.signal.aborted) setProjectFiles(files);
    }).catch(reason => { if (!controller.signal.aborted) setError(String(reason)); });
    return () => controller.abort();
  }, [filtered, project, projectPath, projectRevision]);

  const matches = useMemo(() => {
    if (!filtered) return {};
    const group = assetTypes.find(group => group.label === type);
    const accepts = (ext: string) => (!extensions || extensions.includes(ext)) &&
      (type === "Other" ? !assetTypes.some(group => group.extensions.includes(ext)) : !group || group.extensions.includes(ext));
    return {
      game: gameFiles && matchAssetPaths(gameFiles, search, accepts),
      project: projectFiles && matchAssetPaths(projectFiles, search, (ext, file) => {
        if (!accepts(ext)) return false;
        if (!onPick) return true;
        const asset = project?.resourceFiles.get(file);
        return !!asset && (!acceptProject || acceptProject(asset));
      }),
    };
  }, [filtered, type, extensions, gameFiles, projectFiles, search, onPick, project, acceptProject]);
  const canPickProject = (asset: IndexedResource) => (!extensions || extensions.includes(asset.ext)) &&
    (!acceptProject || acceptProject(asset));
  const canPickGame = (asset: GameAsset) => (!extensions || extensions.includes(asset.ext)) &&
    /^[a-z0-9_]{1,16}$/.test(gameAssetResref(asset));
  const refreshGame = () => {
    setError("");
    invalidateGameAssetIndex();
    setGameRevision(value => value + 1);
  };
  const indexing = filtered && ((gameAvailable && !gameFiles) || (project && !projectFiles));

  return <AssetBrowserContext.Provider value={{
    onPick, canPickProject, canPickGame, disabled, currentResref: currentResref?.toLowerCase(),
    projectPaths: matches.project?.paths, gamePaths: matches.game?.paths,
    expandProject: !!matches.project?.count && matches.project.count <= 250,
    expandGame: !!matches.game?.count && matches.game.count <= 250,
  }}>
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 gap-1 border-b border-border p-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded border border-border bg-background px-1.5">
          <Search size={13} className="shrink-0 text-muted-foreground" />
          <input type="search" aria-label="Search assets" placeholder="Search assets…" value={query}
            className="h-7 min-w-0 flex-1 bg-transparent text-xs outline-none"
            onChange={event => setQuery(event.currentTarget.value)} />
        </div>
        <select aria-label="Asset type" title="Filter by asset type" value={type} className="max-w-[45%] rounded border border-border bg-background px-1 text-xs"
          onChange={event => setType(event.currentTarget.value)}>
          <option value="">All types</option>
          {assetTypes.filter(group => !extensions || extensions.some(ext => group.extensions.includes(ext)))
            .map(group => <option key={group.label}>{group.label}</option>)}
          {!extensions && <option>Other</option>}
        </select>
      </div>
      {error ? <p role="alert" className="px-2 py-1 text-xs text-destructive">{error}</p>
        : indexing && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">Searching assets…</p>}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="vertical" autoSaveId={onPick ? "forge-asset-picker" : "forge-asset-browser"}>
          <ResizablePanel id="asset-project-files" defaultSize={project ? 50 : 25} minSize={12}>
            <ProjectFilesPanel />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize project and game files" />
          <ResizablePanel id="asset-game-files" defaultSize={project ? 50 : 75} minSize={12}>
            <FileTreePanel refresh={gameRevision} onRefresh={refreshGame} />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  </AssetBrowserContext.Provider>;
}
