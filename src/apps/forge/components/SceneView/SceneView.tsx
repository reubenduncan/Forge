import { SceneHistoryControls } from "./SceneHistoryControls";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  MousePointer2,
  Move3d,
  Rotate3d,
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
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { beginTransformEdit, beginVertexEdit, removeSceneObject, rotationAxes, syncSceneTransform } from "@/apps/forge/scene/sceneEditing";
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
];

/** Component type -> ForgeArea array name. */
const COMPONENT_ARRAYS: { type: string; array: string }[] = [
  { type: "creature", array: "creatures" },
  { type: "door", array: "doors" },
  { type: "placeable", array: "placeables" },
  { type: "trigger", array: "triggers" },
  { type: "encounter", array: "encounters" },
  { type: "waypoint", array: "waypoints" },
  { type: "sound", array: "sounds" },
  { type: "store", array: "stores" },
  { type: "camera", array: "cameras" },
  { type: "room", array: "rooms" },
];

/** Resolve a ForgeGameObject's (type, index) by scanning the area's arrays. */
function findComponentRef(
  area: any,
  gameObject: any
): { type: string; index: number } | null {
  if (!area || !gameObject) return null;
  for (const { type, array } of COMPONENT_ARRAYS) {
    const arr = area[array];
    if (Array.isArray(arr)) {
      const index = arr.indexOf(gameObject);
      if (index >= 0) return { type, index };
    }
  }
  return null;
}

/** Center-pane 3D scene/module editor viewport. */
export const SceneView: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);
  const moduleData = useForgeStore((s) => s.moduleData);
  const selection = useForgeStore((s) => s.selection);
  const playMode = useForgeStore((s) => s.playMode);
  const setPlayMode = useForgeStore((s) => s.setPlayMode);
  const setSelection = useForgeStore((s) => s.setSelection);
  // Guards the selection sync so a programmatic 3D selection (driven from the
  // tree/store) doesn't echo back into the store and loop.
  const suppressSelSync = useRef(false);

  const controller = getSceneController();
  const [controlMode, setControlMode] = useState<TabModuleEditorControlMode>(
    controller.controlMode
  );
  const [building, setBuilding] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const sceneQueue = useRef(Promise.resolve());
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

  // Bridge 3D selection -> store. Uses the SAME {type, index} identity the module
  // tree uses (ForgeArea parses the GIT in the same order, so array index ==
  // tree component index). This makes the tree highlight the object and lets the
  // inspector load its template, exactly as if it were selected in the tree.
  useEffect(() => {
    const onSel = (gameObject: any) => {
      if (suppressSelSync.current) return;
      if (!gameObject) {
        setSelection(null);
        return;
      }
      if (controller.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL && !rotationAxes(gameObject).length) {
        controller.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
      }
      const label =
        gameObject.templateResRef ||
        gameObject.tag ||
        gameObject.roomName ||
        gameObject.name ||
        "object";
      // Find the object's (type, index) by scanning the area's component arrays
      // directly — robust against type/array-name mismatches and matching the
      // exact identity the module tree uses.
      const ref = findComponentRef(controller.module?.area, gameObject);
      if (ref) {
        setSelection({ kind: ref.type as any, id: `${ref.type}:${ref.index}`, label, data: ref });
        // Focus the orbit pivot on the clicked object so you can rotate around
        // it (same as selecting it from the tree).
        if (gameObject.container) {
          controller.ui3DRenderer.lookAtObject?.(gameObject.container);
        }
      } else {
        // Truly not a placed component (helper/leftover). Use a non-template kind
        // so the inspector doesn't try to load it as a template/file.
        console.warn(
          "SceneView: clicked object not found in area arrays",
          gameObject?.constructor?.name,
          { hasArea: !!controller.module?.area }
        );
        const uuid = gameObject.container?.uuid || "object";
        setSelection({ kind: "resource", id: `scene:${uuid}`, label, data: { scene: true } });
      }
    };
    controller.addEventListener("onSelectionChanged", onSel);
    return () => controller.removeEventListener("onSelectionChanged", onSel);
  }, [controller, setSelection]);

  useEffect(() => {
    const renderer = controller.ui3DRenderer;
    let finish: (() => void) | undefined;
    const begin = () => {
      const controls = renderer.transformControls;
      const object = controller.selectedGameObject;
      const target = controls.object;
      finish = undefined;
      if (target && controls.mode === "translate") {
        const owner = target.userData.forgeGameObject;
        const index = target.userData.vertexIndex;
        if (typeof index === "number" && (owner instanceof ForgeTrigger || owner instanceof ForgeEncounter)) {
          finish = beginVertexEdit(owner, index);
          return;
        }
      }
      if (!object || target !== object.container) return;
      if (controls.mode === "translate" || (controls.mode === "rotate" && rotationAxes(object).length)) {
        finish = beginTransformEdit(object, controls.mode);
      }
    };
    const end = () => {
      finish?.();
      finish = undefined;
    };
    const onChange = () => {
      const object = controller.selectedGameObject;
      const controls = renderer.transformControls;
      if (finish && object && controls.object === object.container) {
        syncSceneTransform(object, controls.mode === "translate", controls.mode === "rotate");
      }
    };
    let controls: typeof renderer.transformControls;
    const detach = () => {
      controls?.removeEventListener("mouseDown", begin);
      controls?.removeEventListener("objectChange", onChange);
      controls?.removeEventListener("mouseUp", end);
    };
    const attach = () => {
      detach();
      controls = renderer.transformControls;
      controls?.addEventListener("mouseDown", begin);
      controls?.addEventListener("objectChange", onChange);
      controls?.addEventListener("mouseUp", end);
    };
    attach();
    renderer.addEventListener("onCanvasAttached", attach);
    return () => {
      renderer.removeEventListener("onCanvasAttached", attach);
      detach();
    };
  }, [controller]);

  useEffect(() => {
    if (preview || playMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || controller.ui3DRenderer.transformControls?.dragging ||
        (event.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
        const history = ModuleSession.current?.history;
        if (!history) return;
        event.preventDefault();
        if (key === "y" || event.shiftKey) history.redo();
        else history.undo();
      } else if (key === "delete" && controller.selectedGameObject?.sourceStruct) {
        event.preventDefault();
        removeSceneObject(controller.selectedGameObject);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller, preview, playMode]);

  // Bridge store selection -> 3D (so selecting in the tree selects in the scene).
  useEffect(() => {
    if (preview) return;
    const data: any = selection?.data;
    if (!data || typeof data.index !== "number" || typeof data.type !== "string") {
      if (controller.selectedGameObject) {
        suppressSelSync.current = true;
        try {
          controller.selectGameObject(undefined);
        } finally {
          suppressSelSync.current = false;
        }
      }
      return;
    }
    const area: any = controller.module?.area;
    const arr = area?.[`${data.type}s`] as any[] | undefined;
    const obj = Array.isArray(arr) ? arr[data.index] : undefined;
    if (obj && obj !== controller.selectedGameObject) {
      suppressSelSync.current = true;
      try {
        if (controller.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL && !rotationAxes(obj).length) {
          controller.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
        }
        controller.selectGameObject(obj);
        controller.ui3DRenderer.lookAtObject?.(obj.container);
      } catch (e) {
        console.warn("SceneView: failed to select object in 3D", e);
      } finally {
        suppressSelSync.current = false;
      }
    }
  }, [selection, preview, controller]);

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

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    const session = ModuleSession.current;
    if (moduleData && controller.module?.area?.git && controller.module.area.git === session?.payload.git) return;
    setBuilding(!!moduleData);
    setSceneError(null);
    sceneQueue.current = sceneQueue.current.then(async () => {
      if (cancelled) return;
      if (!moduleData) {
        controller.ui3DRenderer.clearModuleObjects();
        controller.module = undefined;
        return;
      }
      if (session !== ModuleSession.current) return;
      const built = await buildSceneModule(controller);
      if (cancelled) return;
      if (built) {
        controller.ui3DRenderer.fitCameraToScene();
      } else {
        setSceneError("Could not load this module’s area into the scene.");
      }
    }).catch(error => {
      console.error("Forge could not load the scene", error);
      if (!cancelled) setSceneError(String(error));
    }).finally(() => {
      if (!cancelled) setBuilding(false);
    });
    return () => { cancelled = true; };
  }, [moduleData, preview, controller]);

  const canPlay = !!openModule && openModule.container !== "folder";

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
            {canPlay ? (playMode ? "Stop play-testing" : "Play-test the loaded module") : openModule?.container === "folder" ? "Build the scene to play it in the game" : "Open a module first"}
          </TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <SceneHistoryControls />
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
                  disabled={t.mode === TabModuleEditorControlMode.ROTATE_CONTROL &&
                    (!controller.selectedGameObject || !rotationAxes(controller.selectedGameObject).length)}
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
          {moduleData?.name ?? openModule?.name ?? "No module"}
        </span>
      </div>

      {/* 3D viewport */}
      <div className={cn("relative min-h-0 flex-1", playMode && "hidden")}>
        <UI3DRendererView context={controller.ui3DRenderer} />
        {sceneError && <div role="alert" className="absolute bottom-2 left-2 rounded bg-background p-2 text-xs text-destructive">
          {sceneError}
        </div>}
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
