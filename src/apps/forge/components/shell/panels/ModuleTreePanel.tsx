import React from "react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { ScenePlacement } from "@/apps/forge/components/Inspector/ScenePlacement";
import { ModuleTree } from "@/apps/forge/components/ModuleTree/ModuleTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export function ModuleTreePanel() {
  const openModule = useForgeStore(state => state.openModule);
  const data = useForgeStore(state => state.moduleData);
  const name = data?.displayName ?? data?.name ?? openModule?.name;
  return <PanelSection title={name ? `Module · ${name}${data?.memoryScene ? " *" : ""}` : "Module"}
    actions={openModule && data && <ScenePlacement compact />}>
    <ModuleTree />
  </PanelSection>;
}
