import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  MousePointer2,
  Move3d,
  Rotate3d,
  Scale3d,
  Maximize,
  Loader2,
} from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { Separator } from "@/apps/forge/ui/separator";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/apps/forge/ui/tooltip";
import { cn } from "@/apps/forge/ui/lib/utils";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { UI3DRendererView } from "@/apps/forge/components/UI3DRendererView";
import { CameraView } from "@/apps/forge/UI3DRenderer";
import {
  TabModuleEditorControlMode,
} from "@/apps/forge/states/tabs/TabModuleEditorState";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { buildSceneModule } from "@/apps/forge/scene/sceneModule";
import { startPlay, stopPlay } from "@/apps/forge/scene/playController";
import { isPreviewMode } from "@/apps/forge/fs/provider";

const TOOLS: {
  mode: TabModuleEditorControlMode;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { mode: TabModuleEditorControlMode.SELECT, label: "Select", icon: MousePointer2 },
  { mode: TabModuleEditorControlMode.TRANSFORM_CONTROL, label: "Move", icon: Move3d },
  { mode: TabModuleEditorControlMode.ROTATE_CONTROL, label: "Rotate", icon: Rotate3d },
  { mode: TabModuleEditorControlMode.SCALE_CONTROL, label: "Scale", icon: Scale3d },
];

/** Center-pane 3D scene/module editor viewport. */
export const SceneView: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);
  const moduleData = useForgeStore((s) => s.moduleData);
  const playMode = useForgeStore((s) => s.playMode);
  const setPlayMode = useForgeStore((s) => s.setPlayMode);
  const setSelection = useForgeStore((s) => s.setSelection);

  const controller = getSceneController();
  const [controlMode, setControlMode] = useState<TabModuleEditorControlMode>(
    controller.controlMode
  );
  const [building, setBuilding] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const playViewportRef = useRef<HTMLDivElement>(null);
  const preview = isPreviewMode();

  // Enable the render loop while mounted. We drive the renderer directly rather
  // than controller.show()/hide() because those assume a tab-manager parent.
  useEffect(() => {
    controller.ui3DRenderer.enabled = true;
    controller.ui3DRenderer.render();
    setTimeout(() => dispatchEvent(new Event("resize")), 50);
    return () => {
      controller.ui3DRenderer.enabled = false;
    };
  }, [controller]);

  // Reflect tool changes triggered elsewhere.
  useEffect(() => {
    const onMode = (mode: TabModuleEditorControlMode) => setControlMode(mode);
    controller.addEventListener("onControlModeChange", onMode);
    return () => controller.removeEventListener("onControlModeChange", onMode);
  }, [controller]);

  // Bridge scene selection -> store (so the inspector reflects clicks in 3D).
  useEffect(() => {
    const onSel = (gameObject: any) => {
      if (!gameObject) {
        setSelection(null);
        return;
      }
      const type = controller.getGameObjectTypeFromGameObject(gameObject);
      const kindMap: Record<string, any> = {
        item: "resource",
      };
      const kind = type ? kindMap[type] || type : "resource";
      const label =
        gameObject.templateResRef ||
        gameObject.tag ||
        gameObject.name ||
        "Scene object";
      const uuid = gameObject.container?.uuid || `${type}`;
      setSelection({ kind, id: `scene:${uuid}`, label, data: { scene: true, type } });
    };
    controller.addEventListener("onSelectionChanged", onSel);
    return () => controller.removeEventListener("onSelectionChanged", onSel);
  }, [controller]);

  // Enter/exit play-test. Mounts the real engine into the play viewport and
  // pauses the editor renderer while playing (skipped in preview).
  useEffect(() => {
    if (playMode) {
      controller.ui3DRenderer.enabled = false;
      if (preview || !openModule) return;
      const container = playViewportRef.current;
      if (!container) return;
      setPlayError(null);
      startPlay(container, openModule.name).catch((e) => {
        console.error("SceneView: startPlay failed", e);
        setPlayError("Failed to start play-test (see console).");
      });
    } else {
      if (!preview) stopPlay();
      controller.ui3DRenderer.enabled = true;
      controller.ui3DRenderer.render();
      setTimeout(() => dispatchEvent(new Event("resize")), 50);
    }
  }, [playMode, openModule?.path, preview, controller]);

  // Build the module scene once the loader has populated ModuleSession (signalled
  // by moduleData changing). Keying off moduleData — not openModule — avoids the
  // race where this effect ran before the async module load finished (which left
  // the first module blank and every later one rendering the previous module).
  useEffect(() => {
    if (preview) return;
    let cancelled = false;

    // No module loaded: unload whatever is currently in the scene.
    if (!moduleData) {
      controller.ui3DRenderer.clearModuleObjects?.();
      controller.module = undefined as any;
      return;
    }

    setBuilding(true);
    const run = async () => {
      try {
        const built = await buildSceneModule(controller);
        if (!cancelled && built) {
          controller.ui3DRenderer.fitCameraToScene?.();
        }
      } finally {
        if (!cancelled) setBuilding(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [moduleData, preview, controller]);

  const canPlay = !!openModule;

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-black">
      {/* Scene toolbar */}
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-panel px-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant={playMode ? "destructive" : "default"}
              disabled={!canPlay}
              onClick={() => setPlayMode(!playMode)}
            >
              {playMode ? <><Square /> Stop</> : <><Play /> Play</>}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {canPlay ? (playMode ? "Stop play-testing" : "Play-test the loaded module") : "Open a module first"}
          </TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-5" />

        {/* Transform tools */}
        {TOOLS.map((t) => {
          const Icon = t.icon;
          return (
            <Tooltip key={t.mode}>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant={controlMode === t.mode ? "secondary" : "ghost"}
                  onClick={() => controller.setControlMode(t.mode)}
                >
                  <Icon />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.label}</TooltipContent>
            </Tooltip>
          );
        })}

        <Separator orientation="vertical" className="mx-1 h-5" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => controller.ui3DRenderer.fitCameraToScene?.()}
            >
              <Maximize />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Fit camera to scene</TooltipContent>
        </Tooltip>

        {building && (
          <span className="ml-2 flex items-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Building scene…
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {openModule ? openModule.name : "No module"}
        </span>
      </div>

      {/* 3D viewport */}
      <div className={cn("relative min-h-0 flex-1", playMode && "hidden")}>
        <UI3DRendererView context={controller.ui3DRenderer} />
        {!openModule && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-md bg-black/40 px-3 py-1.5 text-xs text-muted-foreground">
              Open a .mod/.rim from the file tree to load a module.
            </div>
          </div>
        )}
      </div>

      {/* Play-test mount target: the engine canvas is attached here. */}
      {playMode && (
        <div
          id="forge-play-viewport"
          ref={playViewportRef}
          className="relative min-h-0 flex-1 bg-black"
        >
          {(preview || playError) && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="rounded-md bg-black/50 px-3 py-1.5 text-center text-xs text-muted-foreground">
                {playError
                  ? playError
                  : "Play-test runs the real engine — available with game files loaded (not in UI preview)."}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
