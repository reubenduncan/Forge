import React from "react";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { Inspector } from "@/apps/forge/components/Inspector/Inspector";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/** Right-hand inspector dock. */
export const InspectorPanel: React.FC = () => {
  const selection = useForgeStore((s) => s.selection);

  return (
    <PanelSection
      title={selection ? `Inspector · ${selection.kind}` : "Inspector"}
      bodyClassName="forge-scroll p-0"
    >
      <Inspector />
    </PanelSection>
  );
};
