import React from "react";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/** Bottom status bar: game version, open module, current selection. */
export const ForgeStatusBar: React.FC = () => {
  const gameKey = useForgeStore((s) => s.gameKey);
  const moduleName = useForgeStore((s) => s.moduleData?.displayName ?? s.moduleData?.name ?? s.openModule?.name);
  const memoryScene = useForgeStore(s => s.moduleData?.memoryScene);
  const selection = useForgeStore((s) => s.selection);
  const playMode = useForgeStore((s) => s.playMode);

  return (
    <div className="flex h-6 shrink-0 items-center gap-4 border-t border-border bg-panel px-3 text-xs text-muted-foreground">
      <span className="font-medium uppercase tracking-wide text-foreground/80">
        {gameKey === "tsl" ? "KotOR II (TSL)" : "KotOR"}
      </span>
      <span>·</span>
      <span>
        Module:{" "}
        <span className="text-foreground/80">
          {moduleName ?? "none"}{memoryScene ? " *" : ""}
        </span>
      </span>
      {selection && (
        <>
          <span>·</span>
          <span>
            Selected:{" "}
            <span className="text-foreground/80">
              {selection.label || selection.id} ({selection.kind})
            </span>
          </span>
        </>
      )}
      <div className="ml-auto flex items-center gap-2">
        {playMode && (
          <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary-foreground">
            Playing
          </span>
        )}
      </div>
    </div>
  );
};
