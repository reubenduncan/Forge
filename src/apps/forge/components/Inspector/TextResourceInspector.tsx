import React, { useEffect, useRef, useState } from "react";
import MonacoEditor from "react-monaco-editor";
import * as KotOR from "@/KotOR";
import { Button } from "@/apps/forge/ui/button";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { compileInspectorScript } from "@/apps/forge/module/compileInspectorScript";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { ProjectSession, findResourceFile, defaultResourceDirectory } from "@/apps/forge/project/projectData";
import { saveProjectTextFile } from "@/apps/forge/project/projectWorkflow";
import { readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { textResourceLanguage } from "./textResourceTypes";

const drafts = new WeakMap<ProjectSession, Map<string, string>>();
const unsaved = new Set<string>();

export function useUnsavedInspectorText() {
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.size) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
}

function projectTextPath(entry: ResourceEntry, project: ProjectSession | undefined) {
  if (!project) return undefined;
  if (entry.projectFile) return entry.path;
  if (entry.projectAsset) {
    const file = project.globalAssets.get(`${entry.resType}:${entry.resRef.toLowerCase()}`)?.file;
    return file;
  }
  if (entry.moduleAsset && ModuleSession.current?.payload.projectModule) {
    const module = ModuleSession.current.data.name;
    return findResourceFile(project, entry.resRef, entry.resType, module)?.file ??
      `${defaultResourceDirectory(project, entry.resType, module)}/${entry.name}`;
  }
  return undefined;
}

function decodeText(bytes: Uint8Array, compiled: boolean) {
  if (!bytes) throw new Error("Could not read resource.");
  if (!compiled) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return new TextDecoder("windows-1252").decode(bytes); }
  }
  if (bytes.length < 13 || new TextDecoder().decode(bytes.subarray(0, 8)) !== "NCS V1.0") {
    throw new Error("Invalid NCS header.");
  }
  const script = new KotOR.NWScript(bytes);
  return [...script.instructions.values()].map(instruction => {
    const address = (instruction.address + 13).toString(16).padStart(6, "0");
    return `${address}  ${instruction.toAssemblyString()}`;
  }).join("\n");
}

export function TextResourceInspector({ entry }: { entry: ResourceEntry }) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const playMode = useForgeStore(state => state.playMode);
  const busy = useForgeStore(state => state.projectBusy);
  const projectPath = useForgeStore(state => state.projectPath);
  const project = ProjectSession.current;
  const path = projectTextPath(entry, project);
  const compiled = entry.ext.toLowerCase() === "ncs";
  const readOnly = compiled || !path;
  const memoryScript = !!entry.moduleAsset && !entry.projectResourcePath && !!ModuleSession.current?.data.memoryScene;
  const canCompile = entry.ext.toLowerCase() === "nss" && (!!path || memoryScript);
  const title = compiled ? "NWScript disassembly" : entry.ext === "nss" ? "NWScript source" : "Text editor";
  const language = textResourceLanguage(entry.ext, entry.name) ?? "plaintext";
  const latest = useRef(0);
  const valueRef = useRef<string | undefined>(undefined);
  const savedRef = useRef<string | undefined>(undefined);
  const pendingRef = useRef(false);
  const bomRef = useRef(false);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    latest.current++;
    pendingRef.current = false;
    setText(undefined);
    setError("");
    setStatus("");
    setSaving(false);
    setCompiling(false);
    void readSelectedResource(entry).then(bytes => {
      if (!active) return;
      const value = decodeText(bytes, compiled);
      bomRef.current = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
      savedRef.current = value;
      const draft = path && project && drafts.get(project)?.get(path);
      valueRef.current = draft ?? value;
      setText(valueRef.current);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [entry, path, project, compiled]);

  const save = (value: string) => {
    const state = useForgeStore.getState();
    if (readOnly || state.playMode || state.projectBusy || !project || !path || value === undefined) return;
    if (value === savedRef.current && !pendingRef.current) return;
    pendingRef.current = true;
    const revision = ++latest.current;
    const key = `${projectPath}:${path}`;
    const entries = drafts.get(project) ?? new Map<string, string>();
    drafts.set(project, entries);
    entries.set(path, value);
    unsaved.add(key);
    setSaving(true);
    setError("");
    setStatus("Saving…");
    const bytes = new TextEncoder().encode((bomRef.current ? "\uFEFF" : "") + value);
    void saveProjectTextFile(project, path, bytes).then(() => {
      if (entries.get(path) === value) {
        entries.delete(path);
        unsaved.delete(key);
      }
      if (!activeRef.current || revision !== latest.current) return;
      pendingRef.current = false;
      savedRef.current = value;
      setSaving(false);
      setStatus("Saved");
    }).catch(reason => {
      if (!activeRef.current || revision !== latest.current) return;
      pendingRef.current = false;
      setSaving(false);
      setStatus("");
      setError(String(reason));
    });
  };

  const compile = async () => {
    if (valueRef.current === undefined) return;
    const revision = latest.current;
    setCompiling(true);
    setError("");
    setStatus("Compiling…");
    try {
      const resref = (entry.resRef ?? entry.name.replace(/\.nss$/i, "")).toLowerCase();
      const output = await compileInspectorScript(valueRef.current, path, resref, memoryScript);
      if (activeRef.current && revision === latest.current) setStatus(`Compiled ${output}`);
    } catch (reason) {
      if (activeRef.current && revision === latest.current) {
        setError(reason instanceof Error ? reason.message : String(reason));
        setStatus("");
      }
    } finally {
      if (activeRef.current && revision === latest.current) setCompiling(false);
    }
  };

  const edit = (value: string) => {
    if (readOnly || playMode || busy || compiling || value === valueRef.current) return;
    valueRef.current = value;
    setText(value);
    save(value);
  };

  return <section className="flex min-h-0 flex-1 flex-col border-t border-border text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2 p-2">
      <h2 className="font-semibold">{title}</h2>
      {readOnly && <span className="text-muted-foreground">Read-only</span>}
      {status && <span className="text-muted-foreground" role="status">{status}</span>}
      {!readOnly &&
        <Button type="button" size="sm" variant="outline" disabled={saving || compiling || busy || playMode || text === undefined}
          onClick={() => save(valueRef.current)}>Save</Button>
      }
      {canCompile && <Button type="button" size="sm" variant="outline"
        disabled={saving || compiling || busy || playMode || text === undefined}
        onClick={() => void compile()}>Compile</Button>}
    </div>
    {error && <p className="whitespace-pre-wrap px-2 pb-2 text-destructive" role="alert">{error}</p>}
    {text === undefined && !error && <p className="p-2 text-muted-foreground" role="status">Loading text…</p>}
    {text !== undefined && <div className="min-h-40 min-w-0 flex-1">
      <MonacoEditor width="100%" height="100%" value={text} onChange={edit} language={language} theme="nwscript-dark"
        editorDidMount={(editor, monaco) => {
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save(valueRef.current));
        }}
        options={{
          ariaLabel: title, automaticLayout: true, readOnly: readOnly || playMode || busy || compiling,
          minimap: { enabled: false }, fontSize: 12, lineNumbersMinChars: 3,
          scrollBeyondLastLine: false, wordWrap: "on",
        }} />
    </div>}
  </section>;
}
