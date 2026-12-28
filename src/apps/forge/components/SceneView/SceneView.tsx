import { usePathfindingViewport } from "./usePathfindingViewport";
import { intersectWalkmesh } from "@/apps/forge/scene/sceneWalkmesh";
import { useFootprintGeometryViewport } from "./useFootprintGeometryViewport";
import { beginFootprintVertexDrag, findFootprint, removeFootprintVertex } from "@/apps/forge/scene/footprintGeometry";
import { SceneMarkerControls } from "./SceneMarkerControls";
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { nearestRoomSeam } from "@/apps/forge/module/roomConnections";
import { dropSceneAsset, SCENE_ASSET_MIME } from "@/apps/forge/scene/sceneAssetDrop";
import { SceneHistoryControls } from "./SceneHistoryControls";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  MousePointer2,
  Move3d,
  Magnet,
  MapPin,
  Rotate3d,
  Route,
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
import { beginTransformEdit, removeSceneObject, rotationAxes, setSceneEntry, syncSceneTransform } from "@/apps/forge/scene/sceneEditing";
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
  { type: "item", array: "items" },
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
export const SceneView: React.FC<{ active?: boolean }> = ({ active = true }) => {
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
  const [snap, setSnap] = useState(false);
  const [placingEntry, setPlacingEntry] = useState(false);
  const [pathMode, setPathMode] = useState(false);
  useEffect(() => { setPlacingEntry(false); setPathMode(false); }, [openModule]);
  const snapEnabled = useRef(false);
  const [building, setBuilding] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const sceneQueue = useRef(Promise.resolve());
  const [playError, setPlayError] = useState<string | null>(null);
  const playViewportRef = useRef<HTMLDivElement>(null);
  const preview = isPreviewMode();
  const editingFootprint = useFootprintGeometryViewport(controller, active && !preview && !playMode && !building);
  const editingPath = pathMode && active && !preview && !playMode && !building && !editingFootprint && !!controller.module?.area;
  const pathEditor = usePathfindingViewport(controller, editingPath);
  useEffect(() => {
    if (editingFootprint) {
      setPlacingEntry(false);
      setPathMode(false);
    }
  }, [editingFootprint]);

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
          finish = beginFootprintVertexDrag(owner, index);
          return;
        }
      }
      if (!object || target !== object.container) return;
      if (controls.mode === "translate" || (controls.mode === "rotate" && rotationAxes(object).length)) {
        finish = beginTransformEdit(object, controls.mode);
      }
    };
    const end = () => {
      const object = controller.selectedGameObject;
      if (finish && snapEnabled.current && object instanceof ForgeRoom &&
          controls.mode === "translate" && controls.object === object.container) {
        let best: Vector3 | undefined;
        for (const room of object.area.rooms) {
          if (room === object) continue;
          const candidate = nearestRoomSeam(object, room);
          if (candidate && candidate.lengthSq() <= 1 && (!best || candidate.lengthSq() < best.lengthSq())) best = candidate;
        }
        if (best) {
          object.position.add(best);
          syncSceneTransform(object, true, false);
        }
      }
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
      controls?.setTranslationSnap(snapEnabled.current ? 0.5 : null);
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
    if (!active || preview || playMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || controller.ui3DRenderer.transformControls?.dragging ||
        (event.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
      if (typeof event.key !== "string") return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
        const history = ModuleSession.current?.history;
        if (!history) return;
        event.preventDefault();
        if (key === "y" || event.shiftKey) history.redo();
        else history.undo();
      } else if (editingPath && (key === "escape" || key === "delete")) {
        event.preventDefault();
        if (key === "escape") setPathMode(false);
        else pathEditor.removeSelected();
      } else if (useForgeStore.getState().footprintGeometryEdit && (key === "escape" || key === "delete")) {
        const state = useForgeStore.getState();
        const edit = state.footprintGeometryEdit;
        event.preventDefault();
        if (key === "escape") state.setFootprintGeometryEdit(null);
        else {
          const footprint = findFootprint(controller.module?.area, edit.uuid);
          if (footprint) removeFootprintVertex(footprint, edit.vertex);
        }
      } else if (key === "delete" && controller.selectedGameObject?.sourceStruct) {
        event.preventDefault();
        removeSceneObject(controller.selectedGameObject);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, controller, preview, playMode, editingPath, pathEditor.removeSelected]);

  useEffect(() => {
    if (!active || preview || playMode) return;
    const renderer = controller.ui3DRenderer;
    const keys = new Set<string>();
    const movement = new Set(["w", "a", "s", "d"]);
    const clear = () => keys.clear();
    const press = (event: KeyboardEvent) => {
      if (typeof event.key !== "string") return;
      const key = event.key.toLowerCase();
      if (event.target !== renderer.canvas || !movement.has(key) ||
        event.ctrlKey || event.metaKey || event.altKey || event.isComposing || (key === "w" && event.shiftKey)) return;
      keys.add(key);
      event.preventDefault();
    };
    const release = (event: KeyboardEvent) => {
      if (typeof event.key === "string") keys.delete(event.key.toLowerCase());
    };
    const move = (delta: number) => {
      if (document.activeElement !== renderer.canvas || renderer.transformControls?.dragging) {
        clear();
        return;
      }
      if (!keys.size) return;
      renderer.panSceneCamera(
        Number(keys.has("w")) - Number(keys.has("s")),
        Number(keys.has("d")) - Number(keys.has("a")),
        delta,
      );
    };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    renderer.addEventListener("onBeforeRender", move);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
      renderer.removeEventListener("onBeforeRender", move);
    };
  }, [active, controller, preview, playMode]);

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
        const root = controller.module.ifo.RootNode;
        const entry = new Vector3(
          Number(root.getFieldByLabel("Mod_Entry_X")?.getValue()),
          Number(root.getFieldByLabel("Mod_Entry_Y")?.getValue()),
          Number(root.getFieldByLabel("Mod_Entry_Z")?.getValue()),
        );
        if (entry.toArray().every(Number.isFinite)) controller.ui3DRenderer.frameModuleEntry(entry);
        else controller.ui3DRenderer.fitCameraToScene();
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

  const changeSnap = () => {
    snapEnabled.current = !snapEnabled.current;
    setSnap(snapEnabled.current);
    controller.ui3DRenderer.transformControls?.setTranslationSnap(snapEnabled.current ? 0.5 : null);
  };

  const viewportPoint = (clientX: number, clientY: number) => {
    const renderer = controller.ui3DRenderer;
    const rect = renderer.canvas.getBoundingClientRect();
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    ), renderer.camera);
    const ray = raycaster.ray;
    const hit = intersectWalkmesh(ray, controller.module.area.rooms);
    if (hit) return { point: hit, onWalkmesh: true };
    const target = renderer.orbitControls.target;
    const point = ray.intersectPlane(new Plane(new Vector3(0, 0, 1), -target.z), new Vector3());
    return { point: point ?? target.clone(), onWalkmesh: false };
  };

  const dropAsset = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(SCENE_ASSET_MIME) || !controller.module?.area || building || playMode) return;
    event.preventDefault();
    setSceneError(null);
    const { point, onWalkmesh } = viewportPoint(event.clientX, event.clientY);
    if (snapEnabled.current) {
      point.x = Math.round(point.x * 2) / 2;
      point.y = Math.round(point.y * 2) / 2;
      if (!onWalkmesh) point.z = Math.round(point.z * 2) / 2;
    }
    const data = event.dataTransfer.getData(SCENE_ASSET_MIME);
    void dropSceneAsset(data, point).catch(error => setSceneError(String(error)));
  };

  const canPlay = !!openModule && !openModule.readArchive && openModule.container !== "folder" && openModule.container !== "new" && openModule.container !== "project";

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-black">
      {/* Scene toolbar */}
      <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-panel px-2 [&>button]:shrink-0">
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
            {canPlay ? (playMode ? "Stop play-testing" : "Play-test the loaded module") : (openModule?.readArchive || ["folder", "new", "project"].includes(openModule?.container)) ? "Build the scene to play it in the game" : "Open a module first"}
          </TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <SceneHistoryControls />
        <Separator orientation="vertical" className="mx-1 h-5" />

        <Button size="icon-sm" variant={snap ? "secondary" : "ghost"} disabled={!moduleData || playMode}
          aria-label="Snap placement and room edges" aria-pressed={snap}
          title="Snap movement to the grid and connect nearby matching room edges"
          onClick={changeSnap}>
          <Magnet />
        </Button>

        <Button size="icon-sm" variant={placingEntry ? "secondary" : "ghost"}
          disabled={!moduleData || playMode || building || !!editingFootprint || editingPath}
          aria-label="Place module entry point" aria-pressed={placingEntry}
          title="Click a walkmesh to place the module entry point"
          onClick={() => { setSceneError(null); setPlacingEntry(!placingEntry); }}>
          <MapPin />
        </Button>

        <Button size="icon-sm" variant={editingPath ? "secondary" : "ghost"}
          disabled={!moduleData || playMode || building || !!editingFootprint}
          aria-label="Edit pathfinding" aria-pressed={!!editingPath} title="Edit area pathfinding"
          onClick={() => {
            setSceneError(null);
            setPlacingEntry(false);
            setPathMode(!pathMode);
          }}>
          <Route />
        </Button>

        {/* Transform tools */}
        {TOOLS.map((t) => {
          const Icon = t.icon;
          return (
            <Tooltip key={t.mode}>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant={controlMode === t.mode ? "secondary" : "ghost"}
                  disabled={!!editingFootprint || editingPath || (t.mode === TabModuleEditorControlMode.ROTATE_CONTROL &&
                    (!controller.selectedGameObject || !rotationAxes(controller.selectedGameObject).length))}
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
        {moduleData && !preview && !playMode && <SceneMarkerControls renderer={controller.ui3DRenderer} />}
      </div>

      {/* 3D viewport */}
      <div className={cn("relative min-h-0 flex-1", playMode && "hidden")}
        onDragOver={event => {
          if (!moduleData || building || playMode || editingPath || !event.dataTransfer.types.includes(SCENE_ASSET_MIME)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={editingPath ? undefined : dropAsset}
        onContextMenu={event => {
          if ((editingFootprint || editingPath) && event.target === controller.ui3DRenderer.canvas) event.preventDefault();
        }}
        onClick={event => {
          if (editingFootprint || !placingEntry || !controller.module?.area || event.target !== controller.ui3DRenderer.canvas) return;
          const { point, onWalkmesh } = viewportPoint(event.clientX, event.clientY);
          if (!onWalkmesh) {
            setSceneError("Click a walkable surface to place the entry point.");
            return;
          }
          point.z += 0.02;
          setSceneEntry(point);
          setSceneError(null);
          setPlacingEntry(false);
        }}>
        <UI3DRendererView context={controller.ui3DRenderer} />
        {editingPath && <div className="absolute bottom-2 left-2 max-w-full rounded bg-background p-2 text-xs">
          <div className="flex gap-1" role="group" aria-label="Pathfinding tools">
            <Button size="sm" variant={pathEditor.tool === "add" ? "secondary" : "ghost"}
              aria-pressed={pathEditor.tool === "add"} onClick={() => pathEditor.setTool("add")}>Add points</Button>
            <Button size="sm" variant={pathEditor.tool === "link" ? "secondary" : "ghost"}
              aria-pressed={pathEditor.tool === "link"} onClick={() => pathEditor.setTool("link")}>Connect points</Button>
            <Button size="sm" variant="ghost" disabled={pathEditor.selection === null}
              onClick={pathEditor.removeSelected}>Remove point</Button>
          </div>
          <div role="status" className="px-2 pt-1">{pathEditor.status}</div>
        </div>}
        {editingFootprint && <div role="status" className="pointer-events-none absolute bottom-2 left-2 rounded bg-background p-2 text-xs">
          Click a point to move it, click an edge to add one, or right-click a point to remove it.
        </div>}
        {placingEntry && !sceneError && <div role="status" className="pointer-events-none absolute bottom-2 left-2 rounded bg-background p-2 text-xs">
          Click a walkable surface to place the entry point.
        </div>}
        {sceneError && <div role="alert" className="absolute bottom-2 left-2 rounded bg-background p-2 text-xs text-destructive">
          {sceneError}
        </div>}
        {!openModule && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-md bg-black/40 px-3 py-1.5 text-xs text-muted-foreground">
              Choose a project module or import a game module.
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
