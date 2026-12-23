import React, { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { PanelSection, PanelEmptyState } from "@/apps/forge/components/shell/PanelSection";
import { FileTree } from "@/apps/forge/components/FileTree/FileTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { isPreviewMode } from "@/apps/forge/fs/provider";

/** Game-directory file tree dock (left, top). */
export const FileTreePanel: React.FC = () => {
  const gameDir = useForgeStore((s) => s.gameDir);
  const [refresh, setRefresh] = useState(0);
  const hasDir = !!gameDir || isPreviewMode();

  return (
    <PanelSection title="Game Files" bodyClassName="forge-scroll" actions={
      <Button type="button" variant="ghost" size="icon-sm" className="h-6 w-6 [&_svg]:size-3.5"
        disabled={!hasDir} aria-label="Refresh game files" title="Refresh game files"
        onClick={() => setRefresh(count => count + 1)}>
        <RefreshCw aria-hidden="true" />
      </Button>
    }>
      {hasDir ? (
        <FileTree key={gameDir} refresh={refresh} />
      ) : (
        <PanelEmptyState>
          Set the game directory in Settings to browse files.
        </PanelEmptyState>
      )}
    </PanelSection>
  );
};
