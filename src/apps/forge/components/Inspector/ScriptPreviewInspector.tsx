import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/apps/forge/ui/button";
import type { ForgeCreature } from "@/apps/forge/module-editor/ForgeCreature";
import { previewCreatureScript } from "@/apps/forge/scene/scriptPreview";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export function ScriptPreviewInspector({ creature }: { creature: ForgeCreature }) {
  const module = useForgeStore(state => state.openModule);
  const busy = useForgeStore(state => state.projectBusy);
  const run = useRef<AbortController>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => run.current?.abort(), [module, creature]);

  const start = async () => {
    if (run.current) return;
    const edited = ModuleSession.current?.editedResources.get(resourceKey(creature.templateResRef, creature.templateResType))?.gff;
    const resref = String((edited ?? creature.blueprint)?.RootNode.getFieldByLabel("ScriptSpawn")?.getValue() ??
      creature.scriptSpawn ?? "").trim().toLowerCase();
    if (!resref) {
      setError("Assign a compiled script ResRef to On Spawn first.");
      return;
    }
    const controller = new AbortController();
    run.current = controller;
    setRunning(true);
    setError("");
    setStatus(`Running ${resref}.ncs`);
    try {
      await previewCreatureScript(creature, resref, controller.signal, setStatus);
      setStatus("Preview finished");
    } catch (reason) {
      setStatus(controller.signal.aborted ? "Preview stopped" : "");
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      run.current = null;
      setRunning(false);
    }
  };

  return <div className="grid gap-2 px-3 py-2 text-xs">
    <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={running || busy} onClick={() => void start()}>Fire On Spawn</Button>
      <Button size="sm" variant="outline" disabled={!running} onClick={() => run.current?.abort()}>Stop</Button>
    </div>
    {status && <div role="status">{status}</div>}
    {error && <div role="alert" className="text-destructive">{error}</div>}
  </div>;
}
