import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { ScenePlacement } from "@/apps/forge/components/Inspector/ScenePlacement";
import { ModuleTree } from "@/apps/forge/components/ModuleTree/ModuleTree";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { Button } from "@/apps/forge/ui/button";
import { cn } from "@/apps/forge/ui/lib/utils";

export const ModuleTreePanel: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const openModule = useForgeStore(state => state.openModule);
  const data = useForgeStore(state => state.moduleData);
  const moduleName = data?.displayName ?? data?.name ?? openModule?.name;
  const toggleLabel = collapsed ? "Expand module tree" : "Collapse module tree";
  return <aside aria-label="Scene module tree"
    className={cn("absolute right-2 top-2 z-10 w-56 max-w-[42%] overflow-hidden rounded-md border border-border bg-panel shadow-lg",
      collapsed ? "h-auto" : "h-1/2")}
    onDragOver={event => event.stopPropagation()} onDrop={event => event.stopPropagation()}>
    <PanelSection title={moduleName ? `Module · ${moduleName}${data?.memoryScene ? " *" : ""}` : "Module"}
      className={collapsed ? "h-auto" : undefined}
      actions={<>
        {openModule && data && <ScenePlacement compact />}
        <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6"
          aria-label={toggleLabel} aria-expanded={!collapsed} title={toggleLabel}
          onClick={() => setCollapsed(value => !value)}>
          {collapsed ? <ChevronDown /> : <ChevronUp />}
        </Button>
      </>} bodyClassName={collapsed ? "hidden" : undefined}>
      <ModuleTree />
    </PanelSection>
  </aside>;
};
