import React from "react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { ModuleTree } from "@/apps/forge/components/ModuleTree/ModuleTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/** Module component tree dock (left, bottom). */
export const ModuleTreePanel: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);

  return (
    <PanelSection
      title={openModule ? `Module · ${openModule.name}` : "Module"}
      bodyClassName="forge-scroll"
    >
      <ModuleTree />
    </PanelSection>
  );
};
