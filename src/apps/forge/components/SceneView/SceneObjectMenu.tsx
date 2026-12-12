import React, { useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/apps/forge/ui/dropdown-menu";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { SceneResourceReference } from "@/apps/forge/components/Inspector/SceneResourceReference";
import { duplicateSceneObject, removeSceneObject } from "@/apps/forge/scene/sceneEditing";
import { sceneResourceField } from "@/apps/forge/scene/sceneResourceRename";
import { Dialog, DialogContent, DialogTitle } from "@/apps/forge/ui/dialog";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

interface SceneObjectMenuProps {
  children: React.ReactElement;
  objectAt: (event: React.MouseEvent) => ForgeGameObject | undefined;
}

export function SceneObjectMenu({ children, objectAt }: SceneObjectMenuProps) {
  const [menu, setMenu] = useState<{ target: ForgeGameObject; x: number; y: number }>();
  const target = menu?.target;
  const [rename, setRename] = useState<ForgeGameObject>();
  const [error, setError] = useState("");
  const playMode = useForgeStore(state => state.playMode);
  const canRename = !!target && !!sceneResourceField(target)?.getValue();

  return (
    <>
      {React.cloneElement(children as React.ReactElement<{ onContextMenu?: React.MouseEventHandler }>, {
        onContextMenu: event => {
          if (playMode) return;
          const object = objectAt(event);
          if (!object?.sourceStruct) return;
          event.preventDefault();
          setMenu({ target: object, x: event.clientX, y: event.clientY });
        },
      })}
      <DropdownMenu open={!!menu && !playMode} onOpenChange={open => { if (!open) setMenu(undefined); }}>
        <DropdownMenuTrigger asChild>
          <span aria-hidden tabIndex={-1} className="pointer-events-none fixed size-px"
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={0} onCloseAutoFocus={event => event.preventDefault()}>
          <DropdownMenuItem disabled={!canRename} onSelect={() => setRename(target)}>
            Rename…
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!target} onSelect={async () => {
            try {
              await duplicateSceneObject(target);
            } catch (error) {
              setError(error instanceof Error ? error.message : String(error));
            }
          }}>
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem className="text-destructive" disabled={!target} onSelect={() => removeSceneObject(target)}>
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!rename} onOpenChange={open => { if (!open) setRename(undefined); }}>
        {rename && <DialogContent aria-describedby={undefined}>
          <DialogTitle>Rename {rename.getEditorName()}</DialogTitle>
          <SceneResourceReference object={rename} autoFocus onRenamed={() => setRename(undefined)} />
        </DialogContent>}
      </Dialog>
      <Dialog open={!!error} onOpenChange={open => { if (!open) setError(""); }}>
        {error && <DialogContent aria-describedby={undefined}>
          <DialogTitle>Could not duplicate object</DialogTitle>
          <p role="alert" className="text-sm">{error}</p>
        </DialogContent>}
      </Dialog>
    </>
  );
}
