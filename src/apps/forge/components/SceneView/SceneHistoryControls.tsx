import React from "react";
import { Check, History, Redo2, Undo2 } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/apps/forge/ui/dropdown-menu";
import { useSceneHistory } from "@/apps/forge/scene/useSceneHistory";

export function SceneHistoryControls() {
  const { history, labels, cursor } = useSceneHistory();
  return <>
    <Button size="icon-sm" variant="ghost" aria-label="Undo scene edit" title="Undo (Ctrl/Cmd+Z)"
      disabled={!cursor} onClick={() => history?.undo()}>
      <Undo2 />
    </Button>
    <Button size="icon-sm" variant="ghost" aria-label="Redo scene edit" title="Redo (Ctrl/Cmd+Shift+Z)"
      disabled={cursor === labels.length} onClick={() => history?.redo()}>
      <Redo2 />
    </Button>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Scene edit history" title="Scene edit history"
          disabled={!labels.length}>
          <History />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-auto">
        <DropdownMenuLabel>Scene Edit History</DropdownMenuLabel>
        {["Earliest available state", ...labels].map((label, index) =>
          <DropdownMenuItem key={index} onSelect={() => history?.goTo(index)}
            className={index > cursor ? "text-muted-foreground" : undefined}>
            {index === cursor ? <Check aria-label="Current state" /> : <span className="w-4" />}
            {label}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  </>;
}
