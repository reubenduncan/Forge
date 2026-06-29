import React from "react";
import { PanelSection, PanelEmptyState } from "@/apps/forge/components/shell/PanelSection";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/**
 * Right-hand inspector (Phase 5 renders per-selection editors).
 */
export const InspectorPanel: React.FC = () => {
  const selection = useForgeStore((s) => s.selection);

  return (
    <PanelSection title={selection ? `Inspector · ${selection.kind}` : "Inspector"}>
      {selection ? (
        <div className="p-3 text-xs">
          <div className="mb-1 font-semibold text-foreground">
            {selection.label || selection.id}
          </div>
          <div className="text-muted-foreground">Kind: {selection.kind}</div>
          <div className="text-muted-foreground">Id: {selection.id}</div>
        </div>
      ) : (
        <PanelEmptyState>
          Select an object, template, or resource to inspect it.
        </PanelEmptyState>
      )}
    </PanelSection>
  );
};
