import React, { useEffect, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { SceneView } from "@/apps/forge/components/SceneView/SceneView";
import { DialogueEditor } from "@/apps/forge/components/Dialogue/DialogueEditor";
import { selectedDialogue, type DialogueSource } from "@/apps/forge/components/Dialogue/dialogueSource";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

const tabClass = "border-b-2 border-transparent px-3 py-1.5 text-xs text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground";

export const ScenePanel: React.FC = () => {
  const [tab, setTab] = useState("viewport");
  const [source, setSource] = useState<DialogueSource>();
  const selection = useForgeStore(state => state.selection);
  const playMode = useForgeStore(state => state.playMode);

  const open = (dialogue: DialogueSource) => {
    setSource(dialogue);
    setTab("dialogue");
  };

  useEffect(() => {
    const dialogue = selection && selectedDialogue(selection);
    if (dialogue && !playMode) open(dialogue);
  }, [selection, playMode]);

  useEffect(() => {
    if (playMode) setTab("viewport");
    const frame = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(frame);
  }, [tab, playMode]);

  return <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full min-h-0 flex-col">
    <Tabs.List aria-label="Editing workspace" className="flex shrink-0 border-b border-border bg-panel">
      <Tabs.Trigger value="viewport" className={tabClass}>3D Viewport</Tabs.Trigger>
      <Tabs.Trigger value="dialogue" className={tabClass} disabled={playMode}>Dialogue</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="viewport" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <SceneView active={tab === "viewport"} />
    </Tabs.Content>
    <Tabs.Content value="dialogue" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <DialogueEditor source={source} open={open} active={tab === "dialogue"} />
    </Tabs.Content>
  </Tabs.Root>;
};
