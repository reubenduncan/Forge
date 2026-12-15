import React, { useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import {
  duplicateModuleDialogue,
  removeModuleDialogue,
  renameModuleDialogue,
  type DialogueSource,
} from "@/apps/forge/components/Dialogue/dialogueSource";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { Button } from "@/apps/forge/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/apps/forge/ui/dialog";

const itemClass = "cursor-default rounded px-2 py-1.5 text-xs outline-none focus:bg-accent";

export function DialogueResourceMenu({ source, children }: {
  source: DialogueSource;
  children: React.ReactElement;
}) {
  const playMode = useForgeStore(state => state.playMode);
  const [rename, setRename] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reportError = (error: unknown) => setError(error instanceof Error ? error.message : String(error));

  return <>
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild disabled={playMode}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="z-50 min-w-36 rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
          <ContextMenu.Item className={itemClass} onSelect={() => {
            setName(source.resource);
            setError("");
            setRename(true);
          }}>Rename…</ContextMenu.Item>
          <ContextMenu.Item className={itemClass} onSelect={() => {
            void duplicateModuleDialogue(source).catch(reportError);
          }}>Duplicate</ContextMenu.Item>
          <ContextMenu.Item className={`${itemClass} text-destructive`} onSelect={() => {
            try {
              removeModuleDialogue(source);
            } catch (error) {
              reportError(error);
            }
          }}>Remove</ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
    <Dialog open={rename || !!error} onOpenChange={open => {
      if (!open) {
        setRename(false);
        setError("");
      }
    }}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>{rename ? `Rename ${source.name}` : "Could not edit dialogue"}</DialogTitle>
        {rename && <form className="grid gap-2 text-xs" onSubmit={async event => {
          event.preventDefault();
          setError("");
          setBusy(true);
          try {
            await renameModuleDialogue(source, name);
            setRename(false);
          } catch (error) {
            reportError(error);
          } finally {
            setBusy(false);
          }
        }}>
          <label className="grid gap-1">
            Resource Reference
            <input autoFocus required maxLength={16} spellCheck={false} value={name} disabled={busy}
              className="rounded border border-border bg-background px-2 py-1 font-mono"
              onChange={event => setName(event.currentTarget.value)} />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={busy || name.trim().toLowerCase() === source.resource}>
            Rename
          </Button>
        </form>}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  </>;
}
