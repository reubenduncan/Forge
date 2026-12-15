import { JournalEditor } from "@/apps/forge/components/Journal/JournalEditor";
import { selectedJournal, type JournalSource } from "@/apps/forge/components/Journal/journalSource";
import React, { useEffect, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { SceneView } from "@/apps/forge/components/SceneView/SceneView";
import { DialogueEditor } from "@/apps/forge/components/Dialogue/DialogueEditor";
import { moduleDialogueSelection, selectedDialogue, type DialogueSource } from "@/apps/forge/components/Dialogue/dialogueSource";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

const tabClass = "border-b-2 border-transparent px-3 py-1.5 text-xs text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground";

export const ScenePanel: React.FC = () => {
  const [tab, setTab] = useState("viewport");
  const [journal, setJournal] = useState<JournalSource>();
  const [source, setSource] = useState<DialogueSource>();
  const selection = useForgeStore(state => state.selection);
  const openModule = useForgeStore(state => state.openModule);
  const moduleData = useForgeStore(state => state.moduleData);
  const playMode = useForgeStore(state => state.playMode);

  const open = (dialogue: DialogueSource) => {
    setSource(dialogue);
    setTab("dialogue");
  };

  useEffect(() => {
    setSource(current => current?.session ? undefined : current);
    setJournal(current => current?.session ? undefined : current);
  }, [openModule]);

  useEffect(() => {
    setSource(current => current?.session && !selectedDialogue(moduleDialogueSelection(current)) ? undefined : current);
  }, [moduleData]);

  useEffect(() => {
    const dialogue = selection && selectedDialogue(selection);
    if (playMode) return;
    if (dialogue) open(dialogue);
    const selected = selectedJournal(selection);
    if (selected) {
      setJournal(selected);
      setTab("journal");
    }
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
      <Tabs.Trigger value="journal" className={tabClass} disabled={playMode}>Journal</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="viewport" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <SceneView active={tab === "viewport"} />
    </Tabs.Content>
    <Tabs.Content value="dialogue" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <DialogueEditor source={source} open={open} active={tab === "dialogue"} />
    </Tabs.Content>
    <Tabs.Content value="journal" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <JournalEditor source={journal} open={setJournal} />
    </Tabs.Content>
  </Tabs.Root>;
};
