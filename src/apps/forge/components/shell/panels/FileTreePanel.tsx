import React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { FileTree } from "@/apps/forge/components/FileTree/FileTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { isPreviewMode } from "@/apps/forge/fs/provider";
import { AssetSourceSection } from "@/apps/forge/components/Assets/AssetSourceSection";
import { useAssetBrowser } from "@/apps/forge/components/Assets/AssetBrowserContext";

export function FileTreePanel({ refresh, onRefresh }: { refresh: number; onRefresh: () => void }) {
  const gameDir = useForgeStore(state => state.gameDir);
  const { onPick, expandGame } = useAssetBrowser();
  const hasDir = !!gameDir || isPreviewMode();

  return <AssetSourceSection title="Game Files" expanded={expandGame} actions={!onPick &&
    <Button type="button" variant="ghost" size="icon-sm" className="h-6 w-6 [&_svg]:size-3.5"
      disabled={!hasDir} aria-label="Refresh game files" title="Refresh game files" onClick={onRefresh}>
      <RefreshCw aria-hidden="true" />
    </Button>}>
    {hasDir ? <FileTree key={gameDir} refresh={refresh} /> :
      <p className="p-2 text-xs text-muted-foreground">Set the game directory in Settings to browse files.</p>}
  </AssetSourceSection>;
}
