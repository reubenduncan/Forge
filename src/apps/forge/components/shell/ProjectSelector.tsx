import React, { useState } from "react";
import { FolderOpen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/apps/forge/ui/dialog";
import { Button } from "@/apps/forge/ui/button";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { isPreviewMode } from "@/apps/forge/fs/provider";
import { chooseProject } from "@/apps/forge/project/projectWorkflow";

export function ProjectSelector() {
  const projectPath = useForgeStore(state => state.projectPath);
  const busy = useForgeStore(state => state.projectBusy);
  const [error, setError] = useState("");
  if (isPreviewMode()) return null;
  return <Dialog open={!projectPath}>
    {!projectPath && <DialogContent onEscapeKeyDown={event => event.preventDefault()}
      onInteractOutside={event => event.preventDefault()} className="[&>button:last-child]:hidden">
      <DialogTitle>Open or create a Forge project</DialogTitle>
      <DialogDescription>Choose a local folder to hold your modules, resources and builds.</DialogDescription>
      <Button disabled={busy} onClick={async () => {
        setError("");
        try { await chooseProject(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
      }}>
        <FolderOpen aria-hidden="true" /> {busy ? "Opening project…" : "Choose Project Folder…"}
      </Button>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </DialogContent>}
  </Dialog>;
}
