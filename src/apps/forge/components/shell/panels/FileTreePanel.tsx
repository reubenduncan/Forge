import React from "react";
import { PanelSection, PanelEmptyState } from "@/apps/forge/components/shell/PanelSection";

/**
 * Game-directory file tree (Phase 3 implements the real lazy tree).
 */
export const FileTreePanel: React.FC = () => {
  return (
    <PanelSection title="Game Files">
      <PanelEmptyState>
        Set the game directory in Settings to browse files.
      </PanelEmptyState>
    </PanelSection>
  );
};
