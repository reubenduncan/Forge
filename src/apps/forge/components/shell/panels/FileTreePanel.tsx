import React from "react";
import { PanelSection, PanelEmptyState } from "@/apps/forge/components/shell/PanelSection";
import { FileTree } from "@/apps/forge/components/FileTree/FileTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { isPreviewMode } from "@/apps/forge/fs/provider";

/** Game-directory file tree dock (left, top). */
export const FileTreePanel: React.FC = () => {
  const gameDir = useForgeStore((s) => s.gameDir);
  const hasDir = !!gameDir || isPreviewMode();

  return (
    <PanelSection title="Game Files" bodyClassName="forge-scroll">
      {hasDir ? (
        <FileTree />
      ) : (
        <PanelEmptyState>
          Set the game directory in Settings to browse files.
        </PanelEmptyState>
      )}
    </PanelSection>
  );
};
