import React from "react";
import { PanelSection, PanelEmptyState } from "@/apps/forge/components/shell/PanelSection";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/**
 * Module component tree (Phase 4 implements grouping by template type).
 */
export const ModuleTreePanel: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);

  return (
    <PanelSection title={openModule ? `Module · ${openModule.name}` : "Module"}>
      <PanelEmptyState>
        {openModule
          ? "Loading module components…"
          : "Open a .mod or .rim from the file tree to load a module."}
      </PanelEmptyState>
    </PanelSection>
  );
};
