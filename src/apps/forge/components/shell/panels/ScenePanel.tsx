import { useModuleBlenderExports } from "@/apps/forge/components/SceneView/useModuleBlenderExports";
import { readInterfaceSetting, writeInterfaceSetting } from "@/apps/forge/settings/interfaceSettings";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { TwoDAEditor, type TwoDASource } from "@/apps/forge/components/TwoDA/TwoDAEditor";
import { readSelectedResource, selectionResource } from "@/apps/forge/fs/selectedResource";
import { JournalEditor } from "@/apps/forge/components/Journal/JournalEditor";
import { selectedJournal, type JournalSource } from "@/apps/forge/components/Journal/journalSource";
import React, { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/apps/forge/ui/resizable";
import { ScriptSequencer, SequencerToggle } from "@/apps/forge/components/Sequencer/ScriptSequencer";
import { SceneView } from "@/apps/forge/components/SceneView/SceneView";
import { DialogueEditor } from "@/apps/forge/components/Dialogue/DialogueEditor";
import { moduleDialogueSelection, selectedDialogue, type DialogueSource } from "@/apps/forge/components/Dialogue/dialogueSource";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

import { buildGameplayTest, launchGameplayTest, type GameplayRuntimeWindow, type GameplayTestBuild } from "@/apps/forge/scene/playController";

import type { GameplayGlobal, GameplayVariables } from "@/apps/forge/scene/gameplayVariables";

const gameplayDocument = '<!doctype html><html><body style="margin:0;overflow:hidden;background:black;width:100vw;height:100vh;cursor:none"></body></html>';

const tabClass = "border-b-2 border-transparent px-3 py-1.5 text-xs text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground";

export const ScenePanel: React.FC = () => {
  const [tab, setTab] = useState("viewport");
  const [sequencerOpen, setSequencerOpen] = useState(false);
  const sequencerPanel = useRef<ImperativePanelHandle>(null);
  const toggleSequencer = () => {
    if (sequencerOpen) sequencerPanel.current?.collapse();
    else {
      const size = readInterfaceSetting("sequencer-open-size");
      sequencerPanel.current?.resize(typeof size === "number" && size >= 15 && size <= 75 ? size : 40);
    }
  };
  const [twoDA, setTwoDA] = useState<TwoDASource>();
  const [journal, setJournal] = useState<JournalSource>();
  const [source, setSource] = useState<DialogueSource>();
  const selection = useForgeStore(state => state.selection);
  const projectPath = useForgeStore(state => state.projectPath);
  const openModule = useForgeStore(state => state.openModule);
  const moduleData = useForgeStore(state => state.moduleData);
  useModuleBlenderExports(projectPath, openModule?.path);
  const playMode = useForgeStore(state => state.playMode);
  const gameplayFrame = useRef<HTMLIFrameElement>(null);
  const gameplayRun = useRef<{ abort: AbortController; mounted: boolean }>(null);
  const [gameplay, setGameplay] = useState<{ active: boolean; status: string; error?: string; ready?: boolean; build?: GameplayTestBuild }>({
    active: false, status: "",
  });

  const stopGameplay = () => {
    gameplayRun.current?.abort.abort();
    gameplayRun.current = null;
    useForgeStore.getState().setPlayMode(false);
    setGameplay({ active: false, status: "" });
  };

  const failGameplay = (signal: AbortSignal, error: unknown) => {
    if (signal.aborted) return;
    stopGameplay();
    setGameplay({ active: false, status: "", error: error instanceof Error ? error.message : String(error) });
  };

  const startGameplay = async (variables: GameplayVariables) => {
    if (gameplayRun.current || useForgeStore.getState().projectBusy) return;
    const abort = new AbortController();
    gameplayRun.current = { abort, mounted: false };
    setGameplay({ active: true, status: "Saving and building the module…" });
    try {
      const build = await buildGameplayTest();
      if (abort.signal.aborted) return;
      if (!build) { stopGameplay(); return; }
      setGameplay({ active: true, status: "Starting KotOR.js…", build: { ...build, variables } });
      useForgeStore.getState().setPlayMode(true);
    } catch (error) {
      failGameplay(abort.signal, error);
    }
  };

  const setGameplayGlobals = (globals: GameplayGlobal[]) => {
    if (!gameplay.ready) return;
    const runtime = gameplayFrame.current?.contentWindow as GameplayRuntimeWindow | null;
    runtime?.setForgeGameplayGlobals?.(globals);
  };

  const mountGameplay = (frame: HTMLIFrameElement) => {
    const run = gameplayRun.current;
    if (!run || run.mounted || !gameplay.build) return;
    run.mounted = true;
    const { signal } = run.abort;
    const timeout = window.setTimeout(() => failGameplay(signal, "KotOR.js timed out while starting the module."), 120_000);
    signal.addEventListener("abort", () => window.clearTimeout(timeout), { once: true });
    void launchGameplayTest(frame, gameplay.build, signal, status => {
      if (signal.aborted) return;
      if (!status) {
        window.clearTimeout(timeout);
        frame.contentWindow?.focus();
      }
      setGameplay(current => ({ ...current, status: status || "Gameplay test running", ready: !status }));
    }, error => failGameplay(signal, error)).catch(error => failGameplay(signal, error));
  };

  useEffect(() => {
    setGameplay({ active: false, status: "" });
    return () => {
      if (gameplayRun.current) {
        gameplayRun.current.abort.abort();
        gameplayRun.current = null;
        useForgeStore.getState().setPlayMode(false);
      }
    };
  }, [openModule?.path, projectPath]);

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
    <Tabs.Content value="viewport" forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="vertical" autoSaveId="forge-scene-layout">
          <ResizablePanel id="scene-viewport" defaultSize={100} minSize={25}>
            <div className={playMode ? "hidden" : "h-full"}>
              <SceneView active={tab === "viewport"} />
            </div>
            {playMode && gameplay.build && <iframe ref={gameplayFrame} title="KotOR.js gameplay test" srcDoc={gameplayDocument}
              className="block size-full border-0 bg-black" onLoad={event => mountGameplay(event.currentTarget)} />}
          </ResizablePanel>
          <ResizableHandle aria-label="Resize Sequencer" disabled={!sequencerOpen}
            className={sequencerOpen ? undefined : "hidden"} />
          <ResizablePanel ref={sequencerPanel} id="scene-sequencer" defaultSize={0} minSize={15} collapsible
            onResize={size => {
              setSequencerOpen(size > 0);
              if (size > 0) writeInterfaceSetting("sequencer-open-size", size);
            }}>
            <ScriptSequencer key={openModule?.path ?? "empty"} active={tab === "viewport"}
              open={sequencerOpen} onToggle={toggleSequencer}
              gameplay={{ ...gameplay, available: !!projectPath && !!moduleData, start: startGameplay, stop: stopGameplay, setGlobals: setGameplayGlobals }} />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
      {!sequencerOpen && <SequencerToggle open={false} onToggle={toggleSequencer} />}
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
