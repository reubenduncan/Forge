import { ResRefPickerButton } from "@/apps/forge/components/Project/ResourcePicker";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import * as KotOR from "@/KotOR";
import React, { useEffect, useState } from "react";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { renameSceneResource, sceneResourceField, assignSceneTemplate } from "@/apps/forge/scene/sceneResourceRename";
import { Button } from "@/apps/forge/ui/button";

export function SceneResourceReference({ object, autoFocus, onRenamed }: {
  object: ForgeGameObject;
  autoFocus?: boolean;
  onRenamed?: () => void;
}) {
  const inputId = React.useId();
  const field = sceneResourceField(object);
  const current = String(field?.getValue() ?? "");
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setName(current); }, [current]);

  if (!field || !current) return null;
  return (
    <form className="grid gap-1 px-3 py-2 text-xs" onSubmit={async event => {
      event.preventDefault();
      setError("");
      setBusy(true);
      try {
        await renameSceneResource(object, name);
        setName(String(field.getValue()));
        onRenamed?.();
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
      }
    }}>
      <label htmlFor={inputId}>Resource Reference</label>
      <div className="flex gap-2">
        <input id={inputId} autoFocus={autoFocus} value={name} maxLength={16} spellCheck={false}
          className="min-w-0 flex-1 rounded border border-border bg-background px-1 font-mono"
          onChange={event => setName(event.currentTarget.value)} disabled={busy} />
        {!(object instanceof ForgeRoom) && <ResRefPickerButton field="Template" value={current}
          extensions={[KotOR.ResourceTypes.getKeyByValue(object.templateResType)]} disabled={busy}
          onSelect={async resref => { await assignSceneTemplate(object, resref); setName(resref); onRenamed?.(); }} />}
        <Button size="sm" variant="outline" disabled={busy || name.trim().toLowerCase() === current.toLowerCase()}>
          Rename
        </Button>
      </div>
      {error && <div role="alert" className="text-destructive">{error}</div>}
    </form>
  );
}
