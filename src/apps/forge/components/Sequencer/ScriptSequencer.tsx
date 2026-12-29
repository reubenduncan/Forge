import { gameplayVariables, type GameplayGlobal, type GameplayVariables } from "@/apps/forge/scene/gameplayVariables";
import { previewEventDirection } from "@/apps/forge/scene/scriptPreviewSceneOwners";
import { selectionResource } from "@/apps/forge/fs/selectedResource";
import React, { useEffect, useReducer, useRef, useState } from "react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/apps/forge/ui/resizable";
import { Button } from "@/apps/forge/ui/button";
import { ChevronDown, ChevronRight, Play, Square } from "lucide-react";
import { TEMPLATE_SCHEMAS } from "@/apps/forge/components/Inspector/template/schemas";
import type { PreviewActionEvent } from "@/apps/forge/scene/scriptPreviewTimeline";
import { previewSceneScript, type ScenePreviewEvent } from "@/apps/forge/scene/scriptPreview";
import { previewObjectLabel, previewVariableId, type PreviewVariable } from "@/apps/forge/scene/scriptPreviewVariables";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { sceneObject } from "@/apps/forge/scene/sceneEditing";
import { SequencerVariables } from "./SequencerVariables";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

const columnTitle = "shrink-0 border-b border-border bg-panel px-2 py-1.5 text-xs font-semibold";
const selectClass = "min-w-0 rounded border border-border bg-background px-2 py-1 text-xs";

export function SequencerToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return <button type="button" aria-expanded={open}
    className="flex w-full shrink-0 items-center gap-2 border-t border-border bg-panel px-3 py-1.5 text-left text-xs font-semibold hover:bg-accent/50"
    onClick={onToggle}><Chevron size={14} /> Sequencer</button>;
}

interface GameplayControls {
  active: boolean;
  available: boolean;
  status: string;
  error?: string;
  ready?: boolean;
  start(variables: GameplayVariables): void;
  setGlobals(globals: GameplayGlobal[]): void;
  stop(): void;
}

export function ScriptSequencer({ active, open, onToggle, gameplay }: {
  active: boolean;
  open: boolean;
  onToggle: () => void;
  gameplay: GameplayControls;
}) {
  const [participantId, setParticipantId] = useState("");
  const [seeds, setSeeds] = useState<PreviewVariable[]>([]);
  const [values, setValues] = useState<PreviewVariable[]>([]);
  const [, refresh] = useReducer(value => value + 1, 0);
  const scene = getSceneController();
  const area = scene.module?.area;
  const selection = useForgeStore(state => state.selection);
  const moduleData = useForgeStore(state => state.moduleData);
  const selectionData = selection?.data as { type?: string; index?: number };
  const selected = selectionData?.type && typeof selectionData.index === "number" ? sceneObject(selectionData.type, selectionData.index) : undefined;
  const creatures = area?.creatures ?? [];
  const objects: ForgeGameObject[] = area ? [...creatures, ...area.triggers, ...area.waypoints, ...area.doors, ...area.placeables,
    ...area.encounters, ...area.stores, ...area.items, ...area.sounds] : [];
  const session = ModuleSession.current;
  const moduleSelected = selection?.kind === "module" || !!session?.payload.projectModule &&
    selectionResource(selection)?.projectModuleName === session.data.name;
  const showGameplay = moduleSelected || gameplay.active;
  const owner = !showGameplay && selected && objects.includes(selected) ? selected : undefined;
  const schema = owner && TEMPLATE_SCHEMAS[selection.kind];
  const scriptFields = schema?.categories.find(category => category.id === "scripts")?.fields ?? [];
  const blueprint = owner && (session?.editedResources.get(resourceKey(owner.templateResRef, owner.templateResType))?.gff ?? owner.blueprint);
  const scripts = owner ? scriptFields.flatMap(def => {
    const field = blueprint?.RootNode.getFieldByLabel(def.field);
    return field ? [{ ...def, owner, script: String(field.getValue() ?? "").trim().toLowerCase() }] : [];
  }) : [];
  const needsParticipant = scripts.some(row => previewEventDirection(row.field));
  const participant = creatures.find(object => object.uuid === participantId) ?? creatures[0];
  const module = useForgeStore(state => state.openModule);
  const busy = useForgeStore(state => state.projectBusy);
  const run = useRef<AbortController>(null);
  const lastEvent = useRef<ScenePreviewEvent | undefined>(undefined);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const automaticScroll = useRef(0);
  const [timeline, setTimeline] = useState<PreviewActionEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => {
    run.current?.abort();
  }, [module]);
  useEffect(() => {
    if (!active || gameplay.active) run.current?.abort();
  }, [active, gameplay.active]);
  useEffect(() => {
    scene.addEventListener("onModuleLoaded", refresh);
    scene.addEventListener("onSceneTemplateChanged", refresh);
    scene.addEventListener("onScenePropertiesChanged", refresh);
    return () => {
      scene.removeEventListener("onModuleLoaded", refresh);
      scene.removeEventListener("onSceneTemplateChanged", refresh);
      scene.removeEventListener("onScenePropertiesChanged", refresh);
    };
  }, [scene]);

  useEffect(() => {
    const container = log.current;
    if (!follow.current || !container) return;
    const active = container.querySelector<HTMLElement>('[data-state="running"]');
    container.scrollTop = active ? Math.max(0, active.offsetTop + active.offsetHeight - container.clientHeight)
      : container.scrollHeight;
    automaticScroll.current = container.scrollTop;
  }, [timeline, open, showGameplay]);

  const trace = (event: PreviewActionEvent) => {
    setTimeline(current => {
      const index = current.findIndex(row => row.id === event.id);
      if (index < 0) return [...current.slice(-149), event];
      const next = current.slice();
      next[index] = event;
      return next;
    });
  };


  const start = async (event: ScenePreviewEvent) => {
    if (run.current) return;
    if (previewEventDirection(event.field) && !event.participant) {
      setError("Choose a creature for this event.");
      return;
    }
    lastEvent.current = event;
    const abort = new AbortController();
    run.current = abort;
    follow.current = true;
    setTimeline([]);
    const initial = seeds.filter(variable => !variable.object || objects.includes(variable.object));
    setValues(initial);
    setRunning(true);
    setError("");
    setStatus(`Running ${event.script}.ncs`);
    try {
      await previewSceneScript(event, abort.signal, setStatus, trace, initial, variable => {
        setValues(current => [...current.filter(value => previewVariableId(value) !== previewVariableId(variable)), variable]);
      });
      setStatus("Preview finished");
    } catch (reason) {
      setStatus(abort.signal.aborted ? "Preview stopped" : "");
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      run.current = null;
      setRunning(false);
    }
  };

  const stop = () => run.current?.abort();
  const updateSeeds = (next: PreviewVariable[]) => {
    setSeeds(next);
    if (gameplay.ready) {
      gameplay.setGlobals(gameplayVariables(next.filter(variable => !variable.object && !seeds.includes(variable))).globals);
    }
  };
  const currentEvent = running ? lastEvent.current : undefined;
  const canStopInScripts = scripts.some(row => currentEvent?.owner === row.owner && row.field === currentEvent.field);

  if (!active) return null;
  return <section aria-label="Sequencer" className={open ? "flex h-full min-h-0 flex-col bg-panel" : "hidden"}>
    <SequencerToggle open={open} onToggle={onToggle} />
    <div className="min-h-0 flex-1 border-t border-border">
    <ResizablePanelGroup direction="horizontal" autoSaveId="forge-sequencer-columns">
      <ResizablePanel id="sequencer-scripts" defaultSize={28} minSize={18}>
      {showGameplay ? <section aria-label="Gameplay test" className="flex h-full min-h-0 min-w-0 flex-col">
        <h3 className={columnTitle}>Gameplay Test</h3>
        <div className="min-h-0 flex-1 space-y-2 overflow-auto px-2 py-2 text-xs forge-scroll">
          <p className="break-all font-semibold">{moduleData?.displayName ?? moduleData?.name}</p>
          <Button size="sm" variant={gameplay.active ? "destructive" : "default"}
            disabled={!gameplay.active && (!gameplay.available || busy || running)}
            onClick={gameplay.active ? gameplay.stop : () => gameplay.start(gameplayVariables(seeds, area))}>
            {gameplay.active ? <><Square /> Stop Gameplay Test</> : <><Play /> Start Gameplay Test</>}
          </Button>
          {!gameplay.available && !gameplay.active && <p className="text-muted-foreground">Open a project to save and build this scene.</p>}
        </div>
      </section> : <section aria-label="Selected object scripts" className="flex h-full min-h-0 min-w-0 flex-col">
        <div className={`${columnTitle} flex items-center justify-between gap-1`}>
          <h3>Scripts</h3>
          {running && !canStopInScripts &&
            <Button size="icon-sm" variant="ghost" className="size-6" title="Stop preview" aria-label="Stop preview" onClick={stop}><Square /></Button>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto text-xs forge-scroll">
          {owner && moduleData ? <>
            <div className="border-b border-border px-2 py-1.5">
              <p className="break-all font-semibold">{previewObjectLabel(owner)}</p>
              <p className="text-muted-foreground">{schema?.label ?? "Scene object"}</p>
            </div>
            {needsParticipant && <label className="grid gap-1 border-b border-border px-2 py-1.5">Event creature
              <select className={selectClass} value={participant?.uuid ?? ""} disabled={running} onChange={event => setParticipantId(event.target.value)}>
                {!creatures.length && <option value="">No creatures</option>}
                {creatures.map(creature => <option key={creature.uuid} value={creature.uuid}>{previewObjectLabel(creature)}</option>)}
              </select>
            </label>}
            {scripts.map(row => {
              const playing = currentEvent?.owner === row.owner && currentEvent.field === row.field;
              return <div key={row.field} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_auto] items-center gap-1 border-b border-border px-2 py-1">
                <span className="break-words text-muted-foreground">{row.label}</span>
                <input readOnly aria-label={row.label} value={row.script} placeholder="—" title={row.script}
                  className="h-6 min-w-0 rounded border border-border bg-background px-1.5 text-xs" />
                <Button type="button" size="icon-sm" variant="ghost" className="size-6"
                  title={playing ? `Stop ${row.label}` : `Play ${row.label}`}
                  aria-label={playing ? `Stop ${row.label}` : `Play ${row.label}`}
                  disabled={!playing && (running || busy || !row.script || (previewEventDirection(row.field) && !participant))}
                  onClick={() => {
                    if (playing) stop();
                    else void start({ owner: row.owner, script: row.script, field: row.field, label: row.label,
                      participant: previewEventDirection(row.field) ? participant : undefined });
                  }}>
                  {playing ? <Square /> : <Play />}
                </Button>
              </div>;
            })}
            {!scripts.length && <p className="px-2 py-2 text-muted-foreground">This object has no script fields.</p>}
          </> : <p className="px-2 py-2 text-muted-foreground">Select the module to run a gameplay test, or select a scene object to preview its scripts.</p>}
        </div>
      </section>}
      </ResizablePanel>
      <ResizableHandle aria-label={showGameplay ? "Resize Gameplay Test and Test Status" : "Resize Scripts and Action Timeline"} />
      <ResizablePanel id="sequencer-timeline" defaultSize={38} minSize={20}>
      {showGameplay ? <section className="flex h-full min-h-0 min-w-0 flex-col" aria-label="Test status">
        <h3 className={columnTitle}>Test Status</h3>
        <div className="min-h-0 flex-1 space-y-1 overflow-auto break-words px-2 py-1 text-xs forge-scroll">
          {gameplay.status ? <p role="status">{gameplay.status}</p> :
            !gameplay.error && <p className="text-muted-foreground">No gameplay test running.</p>}
          {gameplay.error && <p role="alert" className="text-destructive">{gameplay.error}</p>}
        </div>
      </section> : <section className="flex h-full min-h-0 min-w-0 flex-col" aria-label="Action timeline">
        <h3 className={columnTitle}>Action Timeline</h3>
        {status && <div role="status" className="shrink-0 break-words px-2 py-1 text-xs">{status}</div>}
        {error && <div role="alert" className="shrink-0 break-words px-2 py-1 text-xs text-destructive">{error}</div>}
        <div ref={log} tabIndex={0} aria-label="Recent preview actions"
          className="relative min-h-0 flex-1 overflow-auto text-xs forge-scroll"
          onScroll={event => {
            const element = event.currentTarget;
            if (element.scrollTop === automaticScroll.current) return;
            follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 12;
          }}>
          <ol className="divide-y divide-border">
            {timeline.map(event => <li key={event.id} data-state={event.state} className={`grid gap-0.5 px-2 py-1 ${event.state === "running" ? "bg-accent" : ""}`}>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <time dateTime={`PT${event.time.toFixed(2)}S`} className="font-mono text-muted-foreground">{event.time.toFixed(2)} s</time>
                <span className="min-w-0 break-all font-medium">{event.label}</span>
                <span className="break-all text-muted-foreground">{event.actor}</span>
                <span className={`ml-auto capitalize ${event.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{event.state}</span>
              </div>
              {event.detail && <p className="break-words text-muted-foreground">{event.detail}</p>}
              {event.error && <p className="break-words text-destructive">{event.error}</p>}
            </li>)}
          </ol>
        </div>
      </section>}
      </ResizablePanel>
      <ResizableHandle aria-label={showGameplay ? "Resize Test Status and Temporary Variables" : "Resize Action Timeline and Temporary Variables"} />
      <ResizablePanel id="sequencer-variables" defaultSize={34} minSize={18}>
      <section aria-label="Temporary variables" className="flex h-full min-h-0 min-w-0 flex-col">
        <h3 className={columnTitle}>Temporary Variables</h3>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-1 text-xs forge-scroll">
          <SequencerVariables selected={owner} seeds={seeds} values={showGameplay ? [] : values}
            disabled={showGameplay ? gameplay.active && !gameplay.ready : running}
            onChange={showGameplay ? updateSeeds : setSeeds} showLocals={!showGameplay} />
        </div>
      </section>
      </ResizablePanel>
    </ResizablePanelGroup>
    </div>
  </section>;
}
