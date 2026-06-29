import React from "react";
import { Play, Square, Move3d } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { Separator } from "@/apps/forge/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/apps/forge/ui/tooltip";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/**
 * Center viewport. Phase 6 mounts the UI3DRenderer scene here; Phase 7 mounts
 * the live game engine for play-testing. For now it hosts the scene toolbar
 * (incl. the Play/Stop control) over a placeholder viewport.
 */
export const ScenePanel: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);
  const playMode = useForgeStore((s) => s.playMode);
  const setPlayMode = useForgeStore((s) => s.setPlayMode);

  const canPlay = !!openModule;

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-black">
      {/* Scene toolbar */}
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-panel px-2">
        <Move3d className="h-4 w-4 text-muted-foreground" />
        <span className="text-xs text-muted-foreground">Scene</span>
        <Separator orientation="vertical" className="mx-2 h-4" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant={playMode ? "destructive" : "default"}
              disabled={!canPlay}
              onClick={() => setPlayMode(!playMode)}
            >
              {playMode ? (
                <>
                  <Square /> Stop
                </>
              ) : (
                <>
                  <Play /> Play
                </>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {canPlay
              ? playMode
                ? "Stop play-testing"
                : "Play-test the loaded module"
              : "Open a module first"}
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Viewport area */}
      <div
        id="forge-scene-viewport"
        className="relative flex min-h-0 flex-1 items-center justify-center"
      >
        <div className="text-center text-xs text-muted-foreground">
          {openModule
            ? playMode
              ? "Engine viewport will mount here (Phase 7)."
              : `Scene view for "${openModule.name}" mounts here (Phase 6).`
            : "No module loaded. Open a .mod/.rim from the file tree."}
        </div>
      </div>
    </div>
  );
};
