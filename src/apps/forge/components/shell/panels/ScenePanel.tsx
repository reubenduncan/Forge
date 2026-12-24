import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { TwoDAEditor, type TwoDASource } from "@/apps/forge/components/TwoDA/TwoDAEditor";
import { readSelectedResource, selectionResource } from "@/apps/forge/fs/selectedResource";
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
  const [twoDA, setTwoDA] = useState<TwoDASource>();
  const [journal, setJournal] = useState<JournalSource>();
  const [source, setSource] = useState<DialogueSource>();
  const selection = useForgeStore(state => state.selection);
  const projectPath = useForgeStore(state => state.projectPath);
  const openModule = useForgeStore(state => state.openModule);
  const moduleData = useForgeStore(state => state.moduleData);
  const playMode = useForgeStore(state => state.playMode);
  const geometryFootprint = useForgeStore(state => state.footprintGeometryEdit?.uuid);
  useEffect(() => { if (geometryFootprint) setTab("viewport"); }, [geometryFootprint]);

  const open = (dialogue: DialogueSource) => {
    setSource(dialogue);
    setTab("dialogue");
  };

  useEffect(() => {
    setSource(current => current?.session ? undefined : current);
    setJournal(current => current?.session ? undefined : current);
    setTwoDA(current => current?.id.startsWith("module-asset:") ? undefined : current);
  }, [openModule]);

  useEffect(() => {
    setSource(undefined); setJournal(undefined); setTwoDA(undefined);
  }, [projectPath]);

  useEffect(() => {
    setSource(current => current?.session && !selectedDialogue(moduleDialogueSelection(current)) ? undefined : current);
  }, [moduleData]);

  useEffect(() => {
    if (playMode || selection?.inspectorOnly || selectionResource(selection)?.projectFile) return;
    if (selection?.kind === "module") setTab("viewport");
    const dialogue = selection && selectedDialogue(selection);
    if (dialogue) open(dialogue);
    const selected = selectedJournal(selection);
    if (selected) {
      setJournal(selected);
      setTab("journal");
    }
    const resource = selectionResource(selection);
    if (resource?.ext.toLowerCase() === "2da") {
      setTwoDA({ id: resource.moduleAsset ? `${resource.path}@${ModuleSession.current?.data.name}` : resource.path, name: resource.name, read: () => readSelectedResource(resource) });
      setTab("2da");
    }
  }, [selection, playMode]);

  useEffect(() => {
    if (playMode) setTab("viewport");
    const frame = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(frame);
  }, [tab, playMode]);

  return <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full min-h-0 flex-col">
    <Tabs.List aria-label="Editing workspace" className="flex shrink-0 border-b border-border bg-panel">
      <Tabs.Trigger value="viewport" className={tabClass}>Scene View</Tabs.Trigger>
      <Tabs.Trigger value="dialogue" className={tabClass} disabled={playMode}>Dialogue</Tabs.Trigger>
      <Tabs.Trigger value="journal" className={tabClass} disabled={playMode}>Journal</Tabs.Trigger>
      <Tabs.Trigger value="2da" className={tabClass} disabled={playMode}>2DA</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="viewport" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <SceneView active={tab === "viewport"} />
    </Tabs.Content>
    <Tabs.Content value="dialogue" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <DialogueEditor key={projectPath} source={source} open={open} active={tab === "dialogue"} />
    </Tabs.Content>
    <Tabs.Content value="journal" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <JournalEditor key={projectPath} source={journal} open={setJournal} />
    </Tabs.Content>
    <Tabs.Content value="2da" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
      <TwoDAEditor key={projectPath} source={twoDA} open={setTwoDA} />
    </Tabs.Content>
  </Tabs.Root>;
};
