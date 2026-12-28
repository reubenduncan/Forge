import React, { useState } from "react";
import { Camera, FolderOpen } from "lucide-react";
import { addSceneObject } from "@/apps/forge/scene/sceneEditing";
import { dropSceneAsset, placeProjectResource } from "@/apps/forge/scene/sceneAssetDrop";
import { ResourcePicker, placeableExtensions } from "@/apps/forge/components/Project/ResourcePicker";
import { Button } from "@/apps/forge/ui/button";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export function ScenePlacement({ compact = false }: { compact?: boolean } = {}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const disabled = useForgeStore(state => state.projectBusy || state.playMode || !state.moduleData);
  return <>
    <div className={compact ? "flex items-center gap-1" : "flex flex-wrap gap-2 p-3"}>
      <ResourcePicker title="Place Resource in Scene" extensions={placeableExtensions} placement
        onSelect={asset => asset.source === "project" ? placeProjectResource(asset.resource) : dropSceneAsset(JSON.stringify(asset.resource))}
        trigger={<Button type="button" variant={compact ? "ghost" : "outline"} size="sm"
          className={compact ? "h-6 gap-1 px-2 [&_svg]:size-3" : ""} disabled={disabled || busy}>
          <FolderOpen /> {compact ? "Place" : "Place Resource…"}
        </Button>} />
      <Button type="button" variant="ghost" size={compact ? "icon-sm" : "sm"}
        title="Add Camera" aria-label="Add Camera" disabled={disabled || busy}
        onClick={async () => {
          setBusy(true); setError("");
          try { await addSceneObject("camera"); }
          catch (reason) { setError(String(reason)); }
          finally { setBusy(false); }
        }}><Camera /> {!compact && "Add Camera"}</Button>
    </div>
    {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
  </>;
}
