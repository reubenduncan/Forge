import React from "react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { AddSceneObjectMenu } from "@/apps/forge/components/ModuleTree/AddSceneObjectMenu";
import { ModuleTree } from "@/apps/forge/components/ModuleTree/ModuleTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/** Module component tree dock (left, top). */
export const ModuleTreePanel: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);
  const data = useForgeStore((s) => s.moduleData);
  const moduleName = data?.displayName ?? data?.name ?? openModule?.name;

  return (
    <AddSceneObjectMenu key={openModule?.path} ready={!!openModule && !!data}>
      {(action, details) => (
        <PanelSection
          title={moduleName ? `Module · ${moduleName}` : "Module"}
          actions={action}
          bodyClassName="forge-scroll"
        >
          {details}
          <ModuleTree />
        </PanelSection>
      )}
    </AddSceneObjectMenu>
  );
};
