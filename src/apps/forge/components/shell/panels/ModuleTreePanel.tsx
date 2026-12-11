import React from "react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { ModuleTree } from "@/apps/forge/components/ModuleTree/ModuleTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/** Module component tree dock (left, bottom). */
export const ModuleTreePanel: React.FC = () => {
  const moduleName = useForgeStore((s) => s.moduleData?.name ?? s.openModule?.name);

  return (
    <PanelSection
      title={moduleName ? `Module · ${moduleName}` : "Module"}
      bodyClassName="forge-scroll"
    >
      <ModuleTree />
    </PanelSection>
  );
};
