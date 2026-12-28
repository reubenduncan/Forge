import React, { useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { Pencil, Trash2, Copy, Plus, FolderPlus, ChevronRight } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/apps/forge/ui/dialog";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { ProjectSession, PROJECT_FILE } from "@/apps/forge/project/projectData";
import { createProjectFolder, editProjectEntry } from "@/apps/forge/project/projectWorkflow";
import { duplicateModuleDialogue, type DialogueSource } from "@/apps/forge/components/Dialogue/dialogueSource";

import { assetKindLabel, projectAssetKinds, type AssetKind } from "./projectAssetKinds";

const itemClass = "flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-xs outline-none focus:bg-accent data-[disabled]:opacity-50";

export function ProjectEntryMenu({ path, name, directory = false, dialogue, onError, onAddAsset, onFolderCreated, children }: {
  path: string; name: string; directory?: boolean; dialogue?: DialogueSource;
  onError: (error: string) => void; onAddAsset?: (kind: AssetKind) => void; onFolderCreated?: () => void; children: React.ReactElement;
}) {
  const disabled = useForgeStore(state => state.projectBusy || state.playMode);
  const [action, setAction] = useState<"rename" | "delete" | "new-folder">();
  const [newName, setNewName] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const reserved = [PROJECT_FILE, "modules"].includes(path.toLowerCase());
  const module = !directory && /^modules\/[a-z0-9_]{1,16}\.json$/i.test(path);
  const asset = ProjectSession.current?.resourceFiles.get(path);
  const begin = (next: "rename" | "delete" | "new-folder") => {
    setNewName(next === "new-folder" ? "" : name);
    setError("");
    onError("");
    setAction(next);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!action || working) return;
    setWorking(true);
    setError("");
    onError("");
    try {
      if (action === "new-folder") {
        await createProjectFolder(path, newName);
        onFolderCreated?.();
      } else await editProjectEntry(path, action === "rename" ? newName : undefined);
      setAction(undefined);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      onError(message);
    } finally { setWorking(false); }
  };
  return <>
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild disabled={disabled}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="z-50 min-w-36 rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
          {directory && <>
            {onAddAsset && <ContextMenu.Sub>
              <ContextMenu.SubTrigger className={`${itemClass} data-[state=open]:bg-accent`}>
                <Plus size={13} /> Add Asset <ChevronRight aria-hidden="true" size={13} className="ml-auto" />
              </ContextMenu.SubTrigger>
              <ContextMenu.Portal>
                <ContextMenu.SubContent className="z-50 max-h-[var(--radix-context-menu-content-available-height)] min-w-36 overflow-auto rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
                  {projectAssetKinds.map(({ kind, Icon }) => (
                    <ContextMenu.Item key={kind} className={itemClass} onSelect={() => onAddAsset(kind)}>
                      <Icon size={13} /> New {assetKindLabel(kind)}
                    </ContextMenu.Item>
                  ))}
                </ContextMenu.SubContent>
              </ContextMenu.Portal>
            </ContextMenu.Sub>}
            <ContextMenu.Item className={itemClass} onSelect={() => begin("new-folder")}><FolderPlus size={13} /> New Folder…</ContextMenu.Item>
            <ContextMenu.Separator className="my-1 h-px bg-border" />
          </>}
          <ContextMenu.Item className={itemClass} disabled={reserved} onSelect={() => begin("rename")}>
            <Pencil size={13} /> Rename…
          </ContextMenu.Item>
          {dialogue && <ContextMenu.Item className={itemClass} onSelect={() => void duplicateModuleDialogue(dialogue).catch(reason => onError(String(reason)))}>
            <Copy size={13} /> Duplicate
          </ContextMenu.Item>}
          <ContextMenu.Item className={`${itemClass} text-destructive`} disabled={reserved} onSelect={() => begin("delete")}>
            <Trash2 size={13} /> Delete…
          </ContextMenu.Item>
          {reserved && <p className="px-2 py-1 text-xs text-muted-foreground">Required project entry</p>}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
    <Dialog open={!!action} onOpenChange={open => { if (!open && !working) setAction(undefined); }}>
      {action && <DialogContent>
        <DialogTitle>{action === "new-folder" ? "New Folder" : action === "rename" ? `Rename ${name}` : `Delete ${name}?`}</DialogTitle>
        <DialogDescription className="break-all">
          {action === "delete"
            ? `${path} will be permanently deleted${directory ? " along with its contents" : ""}.${module ? " Its other resources will remain in the project as shared assets." : asset ? " Existing references may need updating." : ""}`
            : module || asset ? "The resource name will change on disk. Existing references to the previous ResRef may need updating." : path}
        </DialogDescription>
        <form className="grid gap-3 text-xs" onSubmit={submit}>
          {action !== "delete" && <label className="grid gap-1">Name
            <input autoFocus required spellCheck={false} disabled={working} value={newName}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setNewName(event.currentTarget.value)}
              className="rounded border border-border bg-background px-2 py-1" />
          </label>}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => setAction(undefined)}>Cancel</Button>
            <Button type="submit" size="sm" variant={action === "delete" ? "destructive" : "default"}
              disabled={working || (action !== "delete" && !newName) || (action === "rename" && newName === name)}>
              {action === "new-folder" ? "Create Folder" : action === "rename" ? "Rename" : "Delete"}
            </Button>
          </div>
        </form>
      </DialogContent>}
    </Dialog>
  </>;
}
