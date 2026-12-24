import { ProjectSession } from "@/apps/forge/project/projectData";
import { saveGlobalAsset, saveProjectScene } from "@/apps/forge/project/projectWorkflow";
import { addToList, exportJournalYaml, importJournalYaml, list, nextStructType, normalizeJournalStructTypes } from "./journalYaml";
import React, { useEffect, useReducer, useRef, useState } from "react";
import * as KotOR from "@/KotOR";
import { Button } from "@/apps/forge/ui/button";
import { GFFFieldsView } from "@/apps/forge/components/Inspector/GFFFieldsView";
import { exportJournal, listModuleJournals, loadJournal, saveJournalYaml, updateModuleJournal, type JournalSource } from "./journalSource";

import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

const DT = KotOR.GFFDataType;
const fieldClass = "min-w-0 rounded border border-border bg-background px-2 py-1 text-xs";
const rowClass = "w-full truncate px-2 py-1 text-left text-xs hover:bg-accent/50 aria-pressed:bg-accent";

function displayText(struct: KotOR.GFFStruct, label: string) {
  const field = struct.getFieldByLabel(label);
  if (field?.getType() === DT.CEXOLOCSTRING) {
    const text = field.getCExoLocString();
    return text.getString()?.str ?? KotOR.TLKManager.GetStringById(text.getRESREF())?.Value ?? "";
  }
  return String(field?.getValue() ?? "");
}

function LocalizedText({ struct, label, change }: {
  struct: KotOR.GFFStruct; label: string; change: () => void;
}) {
  const current = struct.getFieldByLabel(label)?.getCExoLocString();
  const locString = () => (struct.getFieldByLabel(label) ??
    struct.addField(new KotOR.GFFField(DT.CEXOLOCSTRING, label))).getCExoLocString();
  const [locale, setLocale] = useState(0);
  const substrings = current?.getStrings() ?? [];
  const inlineText = substrings[locale]?.str ?? "";
  const ref = current?.getRESREF() ?? -1;
  const referenceText = ref >= 0 ? KotOR.TLKManager.GetStringById(ref)?.Value : undefined;

  return <div className="grid gap-2">
    <label className="grid gap-1">{label} string reference
      <input type="number" min={-1} max={2147483647} step={1} className={fieldClass}
        defaultValue={ref} onBlur={event => {
          const input = event.currentTarget;
          if (!input.validity.valid || !Number.isInteger(input.valueAsNumber)) {
            input.value = String(ref);
          } else if (input.valueAsNumber !== ref) {
            locString().setRESREF(input.valueAsNumber);
            change();
          }
        }} />
    </label>
    {referenceText && <p className="whitespace-pre-wrap text-muted-foreground">{referenceText}</p>}
    {substrings.length > 1 && <label className="grid gap-1">Localized substring
      <select className={fieldClass} value={locale} onChange={event => setLocale(Number(event.currentTarget.value))}>
        {substrings.map((item, index) => <option key={index} value={index}>Language and gender ID {item.StringID}</option>)}
      </select>
    </label>}
    <label className="grid gap-1">{label} inline text
      <textarea key={locale} defaultValue={inlineText} className={`${fieldClass} min-h-16 resize-y`}
        onChange={event => {
          const text = locString();
          const substring = text.getString(locale);
          if (substring) substring.str = event.currentTarget.value;
          else text.addSubString(event.currentTarget.value);
          change();
        }} />
    </label>
  </div>;
}

function JournalFields({ struct, exclude, change }: {
  struct: KotOR.GFFStruct; exclude: string[]; change: () => void;
}) {
  return <GFFFieldsView struct={{ getFields: () => struct.getFields().filter(field => !exclude.includes(field.getLabel())) }}
    editing={{ changed: change }} />;
}

interface JournalDocument {
  source: JournalSource;
  gff: KotOR.GFFObject;
  dirty: boolean;
}

export function JournalEditor({ source, open }: { source?: JournalSource; open: (source: JournalSource) => void }) {
  const [document, setDocument] = useState<JournalDocument>();
  const documents = useRef(new Map<string, JournalDocument>());
  const input = useRef<HTMLInputElement>(null);
  const yamlInput = useRef<HTMLInputElement>(null);
  const activeSource = useRef(source);
  activeSource.current = source;
  const [quest, setQuest] = useState<KotOR.GFFStruct>();
  const [stage, setStage] = useState<KotOR.GFFStruct>();
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useForgeStore(state => state.moduleData);
  const [, moduleLoaded] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const controller = getSceneController();
    controller.addEventListener("onModuleLoaded", moduleLoaded);
    return () => { controller.removeEventListener("onModuleLoaded", moduleLoaded); };
  }, []);
  const session = ModuleSession.current;
  const moduleJournals = session ? listModuleJournals(session) : [];

  useEffect(() => {
    let active = true;
    setQuest(undefined);
    setStage(undefined);
    setFilter("");
    setDocument(undefined);
    setError("");
    setStatus("");
    if (!source) return;
    const useDocument = (doc: JournalDocument) => {
      setDocument({ ...doc, source });
      setQuest(list(doc.gff.RootNode, "Categories")[0]);
      setStatus("");
    };
    const cached = documents.current.get(source.id);
    if (cached && cached.source.session === source.session) {
      useDocument(cached);
      return;
    }
    setStatus("Loading journal…");
    void loadJournal(source).then(gff => {
      if (!active) return;
      const doc = { source, gff, dirty: false };
      documents.current.set(source.id, doc);
      useDocument(doc);
    }).catch(error => {
      if (!active) return;
      setStatus("");
      setError(error instanceof Error ? error.message : String(error));
    });
    return () => { active = false; };
  }, [source]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if ([...documents.current.values()].some(doc => !doc.source.session && doc.dirty)) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const current = document?.source === source ? document : undefined;
  const root = current?.gff.RootNode;
  const quests = root ? list(root, "Categories") : [];
  const stages = quest ? list(quest, "EntryList") : [];
  const change = () => {
    if (!current) return;
    normalizeJournalStructTypes(current.gff.RootNode);
    const doc = documents.current.get(current.source.id);
    doc.dirty = true;
    setDocument({ ...doc, source: current.source });
    updateModuleJournal(current.source, current.gff);
  };
  const addQuest = () => {
    if (!root) return;
    const used = new Set(quests.map(item => displayText(item, "Tag").toLowerCase()));
    let tag = "new_quest";
    for (let i = 2; used.has(tag); i++) tag = `new_quest_${i}`;
    const item = new KotOR.GFFStruct(nextStructType(quests));
    item.addField(new KotOR.GFFField(DT.CEXOSTRING, "Tag", tag));
    item.addField(new KotOR.GFFField(DT.CEXOSTRING, "Comment", ""));
    item.addField(new KotOR.GFFField(DT.CEXOLOCSTRING, "Name"));
    item.addField(new KotOR.GFFField(DT.INT, "PlanetID", -1));
    item.addField(new KotOR.GFFField(DT.INT, "PlotIndex", -1));
    item.addField(new KotOR.GFFField(DT.DWORD, "Priority", 0));
    item.addField(new KotOR.GFFField(DT.LIST, "EntryList"));
    addToList(root, "Categories", item);
    setQuest(item);
    setStage(undefined);
    setFilter("");
    change();
  };
  const addStage = () => {
    if (!quest) return;
    const used = new Set(stages.map(item => Number(item.getFieldByLabel("ID")?.getValue())));
    let id = 1;
    while (used.has(id)) id++;
    const item = new KotOR.GFFStruct(nextStructType(stages));
    item.addField(new KotOR.GFFField(DT.DWORD, "ID", id));
    item.addField(new KotOR.GFFField(DT.WORD, "End", 0));
    item.addField(new KotOR.GFFField(DT.FLOAT, "XP_Percentage", 0));
    item.addField(new KotOR.GFFField(DT.CEXOLOCSTRING, "Text"));
    addToList(quest, "EntryList", item);
    setStage(item);
    change();
  };
  const removeQuest = () => {
    if (!quest || !window.confirm(`Remove ${displayText(quest, "Tag") || "this quest"} and its stages?`)) return;
    root.getFieldByLabel("Categories").removeChildStruct(quest);
    setQuest(list(root, "Categories")[0]);
    setStage(undefined);
    change();
  };
  const removeStage = () => {
    if (!quest || !stage) return;
    quest.getFieldByLabel("EntryList").removeChildStruct(stage);
    setStage(undefined);
    change();
  };
  const save = async () => {
    if (!current) return;
    setSaving(true);
    setError("");
    try {
      const snapshot = new KotOR.GFFObject(current.gff.getExportBuffer());
      let saved: boolean;
      if (ProjectSession.current) {
        if (current.source.session) {
          if (!(await saveProjectScene())) return;
        } else await saveGlobalAsset(current.source.name.replace(/\.jrl$/i, "").toLowerCase(), KotOR.ResourceTypes.jrl, snapshot.getExportBuffer());
        saved = true;
      } else saved = await exportJournal(current.source.name, snapshot);
      if (saved) {
        const doc = documents.current.get(current.source.id);
        if (doc?.gff === current.gff) {
          doc.dirty = false;
          setDocument(previous => previous?.source === current.source ? { ...doc, source: current.source } : previous);
        }
        setStatus("Journal file saved.");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const importYaml = async (file: File) => {
    if (!current || saving) return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const contents = await file.text();
      if (activeSource.current !== current.source) return;
      const questIndex = quests.indexOf(quest);
      const stageIndex = stages.indexOf(stage);
      const result = importJournalYaml(current.gff, contents);
      const updated = { ...current, gff: result.gff, dirty: true };
      const updatedQuests = list(result.gff.RootNode, "Categories");
      const updatedQuest = updatedQuests[questIndex] ?? updatedQuests[0];
      documents.current.set(current.source.id, updated);
      setDocument(updated);
      setQuest(updatedQuest);
      setStage(updatedQuest ? list(updatedQuest, "EntryList")[stageIndex] : undefined);
      updateModuleJournal(current.source, result.gff);
      setStatus(`Imported YAML. ${result.questsAdded} quests added, ${result.entriesAdded} entries added, ${result.entriesUpdated} entries updated.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const exportYaml = async () => {
    if (!current || saving) return;
    setSaving(true);
    setStatus("");
    setError("");
    try {
      if (await saveJournalYaml(current.source.name, exportJournalYaml(current.gff))) {
        setStatus("Journal YAML exported.");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return <div className="flex h-full min-h-0 flex-col bg-panel">
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1 text-xs">
      <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>Open Journal…</Button>
      <input ref={input} type="file" accept=".jrl" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) open({ id: `picked-jrl:${crypto.randomUUID()}`, name: file.name,
          read: async () => new Uint8Array(await file.arrayBuffer()) });
      }} />
      {moduleJournals.length > 0 && <select aria-label="Module journal" className={fieldClass} value=""
        onChange={event => {
          const next = moduleJournals.find(item => item.id === event.currentTarget.value);
          if (next) open(next);
        }}>
        <option value="">Open Module Journal…</option>
        {moduleJournals.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
      {current && <>
        <span className="font-semibold">{current.source.name}{current.dirty && !current.source.session ? " *" : ""}</span>
        <Button type="button" variant="outline" size="sm" disabled={saving || current.source.session?.data.memoryScene} title={current.source.session?.data.memoryScene ? "Use File → Save Module to save this scene." : undefined} onClick={() => void save()}>{ProjectSession.current ? "Save Journal" : "Save Journal File…"}</Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => yamlInput.current?.click()}>Import YAML…</Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void exportYaml()}>Export YAML…</Button>
        <input ref={yamlInput} type="file" accept=".yaml,.yml" hidden onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void importYaml(file);
        }} />
      </>}
      {status && <span role="status" className="text-muted-foreground">{status}</span>}
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </div>
    {!source && <p className="p-3 text-xs text-muted-foreground">Select a .jrl resource or open a journal file.</p>}
    {root && <fieldset disabled={saving} className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)]">
      <aside className="min-h-0 overflow-auto border-r border-border p-2 forge-scroll">
        <div className="flex flex-wrap items-center justify-between gap-1 pb-2">
          <h2 className="text-xs font-semibold">Quests</h2>
          <Button type="button" variant="outline" size="sm" onClick={addQuest}>Add Quest</Button>
        </div>
        <input aria-label="Filter quests" className={`${fieldClass} mb-1 w-full`} value={filter}
          placeholder="Filter quests" onChange={event => setFilter(event.currentTarget.value)} />
        {quests.map((item, index) => {
          const label = displayText(item, "Name") || displayText(item, "Tag") || `Quest ${index + 1}`;
          const tag = displayText(item, "Tag");
          if (!`${label} ${tag}`.toLowerCase().includes(filter.trim().toLowerCase())) return null;
          return <button key={item.uuid} type="button" className={rowClass} title={tag || label} aria-pressed={item === quest}
            onClick={() => { setQuest(item); setStage(undefined); }}>{label}</button>;
        })}
      </aside>
      <div className="min-h-0 min-w-0 overflow-auto p-3 text-xs forge-scroll">
        {quest && <div key={quest.uuid} className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Quest</h2>
            <Button type="button" variant="outline" size="sm" className="text-destructive" onClick={removeQuest}>Remove Quest</Button>
          </div>
          <LocalizedText struct={quest} label="Name" change={change} />
          <JournalFields struct={quest} exclude={["Name", "EntryList"]} change={change} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <h2 className="font-semibold">Stages</h2>
            <Button type="button" variant="outline" size="sm" onClick={addStage}>Add Stage</Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {stages.map((item, index) => <button key={item.uuid} type="button" aria-pressed={item === stage}
              className="rounded border border-border px-2 py-1 hover:bg-accent/50 aria-pressed:bg-accent"
              onClick={() => setStage(item)}>Stage {item.getFieldByLabel("ID")?.getValue() ?? index + 1}</button>)}
          </div>
          {stage && <div key={stage.uuid} className="grid gap-2 rounded border border-border p-2">
            <Button type="button" variant="outline" size="sm" className="justify-self-end text-destructive"
              onClick={removeStage}>Remove Stage</Button>
            <LocalizedText struct={stage} label="Text" change={change} />
            <JournalFields struct={stage} exclude={["Text"]} change={change} />
          </div>}
        </div>}
      </div>
    </fieldset>}
  </div>;
}
