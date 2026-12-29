import React, { useEffect, useReducer, useState } from "react";
import { Button } from "@/apps/forge/ui/button";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { openModuleInBlender } from "@/apps/forge/module/moduleBlender";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { getSceneController } from "@/apps/forge/scene/sceneController";

export function ModuleGeometry({ focus }: { focus?: ForgeRoom }) {
  const project = useForgeStore(state => state.projectPath);
  const module = useForgeStore(state => state.openModule);
  const blocked = useForgeStore(state => state.projectBusy || state.playMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [, refresh] = useReducer(value => value + 1, 0);
  const scene = getSceneController();
  const session = ModuleSession.current;
  const area = scene.module?.area;
  const ready = !!area?.rooms.length && area.git === session?.payload.git && session?.data.name === module?.name;
  useEffect(() => {
    scene.addEventListener("onModuleLoaded", refresh);
    return () => { scene.removeEventListener("onModuleLoaded", refresh); };
  }, [scene]);
  if (!project || !window.electron?.openForgeRoomInBlender) return null;
  return <div className="grid gap-2">
    <Button variant="outline" size="sm" disabled={blocked || busy || !ready} onClick={() => {
      setBusy(true);
      setError("");
      void openModuleInBlender(focus).catch(error => setError(error instanceof Error ? error.message : String(error)))
        .finally(() => setBusy(false));
    }}>{busy ? "Preparing Blender…" : "Open Module in Blender…"}</Button>
    <p className="text-muted-foreground">Export selected rooms or the whole module from Blender’s Forge sidebar.</p>
    {error && <p role="alert" className="break-words text-destructive">{error}</p>}
  </div>;
}
