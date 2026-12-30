import { ResRefPickerButton } from "@/apps/forge/components/Project/ResourcePicker";
import { ProjectSession } from "@/apps/forge/project/projectData";
import { saveGlobalAsset, saveProjectScene } from "@/apps/forge/project/projectWorkflow";
import React, { useEffect, useRef, useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { GripVertical } from "lucide-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/apps/forge/ui/resizable";
import { DialogueLipEditor } from "./DialogueLipEditor";
import { lipDraftKey, type LipDraft } from "./dialogueLip";
import { GenerateVoiceButton } from "./GenerateVoiceButton";
import * as KotOR from "@/KotOR";
import { Button } from "@/apps/forge/ui/button";
import { GFFFieldsView } from "@/apps/forge/components/Inspector/GFFFieldsView";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import {
  addLink, addNode, branches, canMoveBranch, deleteNode, moveBranch, nodes, nodeText, opposite, setField, shiftLink,
  type DialogueLink, type NodeRef,
} from "./dialogueGraph";
import { loadDialogue, moduleDialogueSelection, useModuleDialogues, publishDialogueInspection, saveDialogueFile, saveDialogueText, type DialogueSource } from "./dialogueSource";

import { exportDialogueText, importDialogueText } from "./dialogueText";

const DT = KotOR.GFFDataType;
const control = "min-w-0 rounded border border-border bg-background px-2 py-1 text-xs focus:border-primary";

const contextItem = "cursor-default rounded-sm px-2 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";

function canShift(incoming: DialogueLink | undefined, delta: number) {
  if (!incoming) return false;
  const rows = incoming.owner.getChildStructs();
  const index = rows.indexOf(incoming.link);
  return index >= 0 && index + delta >= 0 && index + delta < rows.length;
}

type SelectedNode = NodeRef & { incoming?: DialogueLink };
type TreeRow = { key: string; depth: number; kind: NodeRef["kind"]; index: number; node?: KotOR.GFFStruct; incoming?: DialogueLink; reference?: boolean };

function buildTree(root: KotOR.GFFStruct) {
  const visited = new Set<KotOR.GFFStruct>();
  const rows: TreeRow[] = [];
  const visit = (row: TreeRow) => {
    row.reference = !!row.node && visited.has(row.node);
    rows.push(row);
    if (!row.node || row.reference) return;
    visited.add(row.node);
    for (const link of branches(root, { kind: row.kind, node: row.node })) addRow(link, row.depth + 1);
  };
  const addRow = (incoming: DialogueLink, depth: number) => {
    const { kind, link } = incoming;
    const index = Number(link.getFieldByLabel("Index")?.getValue());
    visit({ key: link.uuid, depth, kind, index, node: nodes(root, kind)[index], incoming });
  };
  for (const link of branches(root)) addRow(link, 0);
  const unattached = rows.length;
  for (const kind of ["entry", "reply"] as const) {
    nodes(root, kind).forEach((node, index) => {
      if (!visited.has(node)) visit({ key: node.uuid, kind, index, depth: 0, node });
    });
  }
  return { rows, unattached };
}

const nodeLabels = [
  ["Speaker", "Speaker", DT.CEXOSTRING], ["Listener", "Listener", DT.CEXOSTRING],
  ["Script", "Action Script", DT.RESREF], ["Script2", "Second Action Script", DT.RESREF],
  ["VO_ResRef", "Voice-over", DT.RESREF], ["Sound", "Sound", DT.RESREF],
  ["Comment", "Comment", DT.CEXOSTRING], ["Quest", "Quest", DT.CEXOSTRING],
] as const;

function TextProperty({ struct, field, label, type, changed, action }: {
  struct: KotOR.GFFStruct; field: string; label: string; type: number; changed: () => void; action?: React.ReactNode;
}) {
  const value = String(struct.getFieldByLabel(field)?.getValue() ?? "");
  return <label className="grid gap-1">
    {label}
    <div className="flex items-center gap-1"><input key={value} className={control + " min-w-0 flex-1"} defaultValue={value} maxLength={type === DT.RESREF ? 16 : undefined}
      pattern={type === DT.RESREF ? "[a-zA-Z0-9_]*" : undefined}
      onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
      onBlur={event => {
        const input = event.currentTarget;
        if (!input.validity.valid) { input.value = value; return; }
        if (input.value === value) return;
        setField(struct, field, type, input.value);
        changed();
      }} />
    {type === DT.RESREF && <ResRefPickerButton field={field} value={value} onSelect={resref => {
      setField(struct, field, type, resref); changed();
    }} />}
    {action}
    </div>
  </label>;
}

function LinkMenu({ root, parent, linked }: {
  root: KotOR.GFFStruct; parent?: NodeRef; linked: (target: SelectedNode) => void;
}) {
  const kind = parent ? opposite(parent.kind) : "entry";
  const choices = nodes(root, kind);
  if (!choices.length) return null;
  return <ContextMenu.Sub>
    <ContextMenu.SubTrigger className={contextItem}>Link Existing {kind === "entry" ? "Entry" : "Reply"} ▸</ContextMenu.SubTrigger>
    <ContextMenu.Portal>
      <ContextMenu.SubContent className="z-50 max-h-72 max-w-64 overflow-auto rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
        {choices.map((node, index) => <ContextMenu.Item key={node.uuid}
          className={contextItem + " truncate"} onSelect={() => {
            const target = { kind, node };
            linked({ ...target, incoming: addLink(root, target, parent) });
          }}>
          {index} · {nodeText(node).trim() || "(empty)"}
        </ContextMenu.Item>)}
      </ContextMenu.SubContent>
    </ContextMenu.Portal>
  </ContextMenu.Sub>;
}

function confirmDelete(root: KotOR.GFFStruct, node: NodeRef, change: () => void) {
  if (!window.confirm("Delete this node and all links to it?")) return false;
  deleteNode(root, node);
  change();
  return true;
}

function NodeDetails({ root, selected, change, select, active, source, lipDrafts }: {
  root: KotOR.GFFStruct; selected: SelectedNode; change: () => void; select: (value?: SelectedNode) => void; active: boolean; source: DialogueSource; lipDrafts: Map<string, LipDraft>;
}) {
  const { node, kind, incoming } = selected;
  const [voiceRevision, setVoiceRevision] = useState(0);
  const projectPath = useForgeStore(state => state.projectPath);
  const tsl = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL;
  const fields = nodeLabels.filter(([field]) => field !== "Script2" || tsl || node.hasField(field));
  const index = nodes(root, kind).indexOf(node);
  const sound = String(node.getFieldByLabel("Sound")?.getValue() ?? "");
  const voice = sound || String(node.getFieldByLabel("VO_ResRef")?.getValue() ?? "");
  const suffix = `_${kind === "entry" ? "e" : "r"}${index}`;
  const suggestedRef = (source.name.replace(/\.dlg$/i, "").toLowerCase().replace(/[^a-z0-9_]/g, "_") || "voice")
    .slice(0, 16 - suffix.length) + suffix;
  const linkFields = incoming?.link.getFields().filter(field => !["Index", "Active", "Active2"].includes(field.getLabel())) ?? [];
  return <div className="grid gap-3 p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">{kind === "entry" ? "Entry" : "Reply"} {index}</h2>
      <Button type="button" size="sm" variant="outline" className="text-destructive"
        onClick={() => {
          if (confirmDelete(root, selected, change)) select();
        }}>Delete Node</Button>
    </div>
    <label className="grid gap-1">
      Dialogue Text
      <textarea className={control + " min-h-24 resize-y"} defaultValue={nodeText(node)}
        onChange={event => {
          const field = node.getFieldByLabel("Text") ?? node.addField(new KotOR.GFFField(DT.CEXOLOCSTRING, "Text"));
          const text = field.getCExoLocString();
          text.setRESREF(-1);
          const first = text.getString();
          if (first) first.str = event.currentTarget.value;
          else text.addSubString(event.currentTarget.value);
          change();
        }} />
    </label>
    <div className="grid gap-2 sm:grid-cols-2">
      {fields.map(([field, label, type]) => <TextProperty key={field} struct={node} field={field} label={label} type={type} changed={change}
        action={field === "VO_ResRef" && active && <GenerateVoiceButton getText={() => nodeText(node)} resref={voice}
          source={source} suggestedRef={suggestedRef} onGenerated={ref => {
            setField(node, "VO_ResRef", DT.RESREF, ref);
            if (node.getFieldByLabel("Sound")?.getValue()) setField(node, "Sound", DT.RESREF, ref);
            lipDrafts.delete(lipDraftKey(projectPath, source, ref));
            setVoiceRevision(revision => revision + 1);
            change();
          }} />} />)}
      {incoming && <>
        <TextProperty struct={incoming.link} field="Active" label="Condition Script" type={DT.RESREF} changed={change} />
        {(tsl || incoming.link.hasField("Active2")) &&
          <TextProperty struct={incoming.link} field="Active2" label="Second Condition Script" type={DT.RESREF} changed={change} />}
      </>}
    </div>
    <details>
      <summary className="cursor-pointer">Advanced Node Fields</summary>
      <GFFFieldsView struct={{ getFields: () => node.getFields().filter(field =>
        !["Text", "RepliesList", "EntriesList", ...fields.map(([label]) => label)].includes(field.getLabel())) }}
        editing={{ changed: change }} />
    </details>
    {!!linkFields.length && <details>
      <summary className="cursor-pointer">Advanced Link Fields</summary>
      <GFFFieldsView struct={{ getFields: () => linkFields }} editing={{ changed: change }} />
    </details>}
    {active && <DialogueLipEditor key={`${voice}:${voiceRevision}`} resref={voice} source={source} drafts={lipDrafts} />}
  </div>;
}

interface OpenDialogue { source: DialogueSource; gff: KotOR.GFFObject; edited: number; saved: number; }

export function DialogueEditor({ source, open, active }: { source?: DialogueSource; open: (source: DialogueSource) => void; active: boolean }) {
  const [document, setDocument] = useState<OpenDialogue>();
  const documents = useRef(new Map<string, OpenDialogue>());
  const lipDrafts = useRef(new Map<string, LipDraft>());
  const fileInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLInputElement>(null);
  const activeSource = useRef(source);
  activeSource.current = source;
  const [selected, select] = useState<SelectedNode>();
  const dragging = useRef<SelectedNode | undefined>(undefined);
  const [hover, setHover] = useState<{ key: string; position: "before" | "after" | "inside" }>();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const playMode = useForgeStore(state => state.playMode);
  const setSelection = useForgeStore(state => state.setSelection);
  useForgeStore(state => state.moduleData);
  const session = ModuleSession.current;
  const moduleSources = useModuleDialogues();

  useEffect(() => {
    let active = true;
    select(undefined);
    dragging.current = undefined;
    setHover(undefined);
    setCollapsed(new Set());
    setError("");
    setStatus("");
    setDocument(undefined);
    if (!source) { setLoading(false); return; }
    const cached = documents.current.get(source.id);
    if (cached && !source.session) {
      cached.source = source;
      setDocument({ ...cached });
      publishDialogueInspection(source, cached.gff);
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadDialogue(source).then(gff => {
      if (!active) return;
      const doc = { source, gff, edited: 0, saved: 0 };
      documents.current.set(source.id, doc);
      setDocument({ ...doc });
      publishDialogueInspection(source, gff);
    }).catch(error => { if (active) setError(String(error instanceof Error ? error.message : error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [source]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (lipDrafts.current.size || [...documents.current.values()].some(doc => !doc.source.resource && doc.edited !== doc.saved)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const activeDoc = document?.source === source ? document : undefined;
  const root = activeDoc?.gff.RootNode;
  const editable = !playMode && (!activeDoc?.source.session || activeDoc.source.session === session);
  const commit = (doc: OpenDialogue) => {
    doc.edited++;
    setDocument(current => current?.source === doc.source ? { ...doc } : current);
    if (doc.source.resource && doc.source.session === ModuleSession.current) {
      const resref = doc.source.resource;
      const type = KotOR.ResourceTypes.dlg;
      const key = resourceKey(resref, type);
      const part = doc.source.session.editedResources.get(key)?.part;
      doc.source.session.editedResources.set(key, { resref, type, gff: doc.gff, part });
      doc.source.session.revision++;
    }
    publishDialogueInspection(doc.source, doc.gff);
  };
  const change = () => {
    if (activeDoc && editable) commit(documents.current.get(activeDoc.source.id));
  };

  const importText = async (file: File) => {
    if (saving || loading || !editable) return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const input = await file.text();
      if (activeSource.current !== source || useForgeStore.getState().playMode ||
        (source?.session && source.session !== ModuleSession.current)) return;
      const gff = importDialogueText(input, activeDoc?.gff);
      if (activeDoc) {
        if ((nodes(root, "entry").length || nodes(root, "reply").length) &&
          !window.confirm(`Replace the dialogue graph in ${activeDoc.source.name} with the imported text?`)) return;
        const doc = documents.current.get(activeDoc.source.id);
        doc.gff = gff;
        select(undefined);
        setCollapsed(new Set());
        finishDrag();
        commit(doc);
        setStatus("Dialogue text imported.");
      } else {
        const basename = file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 16);
        const imported = {
          id: `imported-dlg:${crypto.randomUUID()}`, name: `${basename || "dialogue"}.dlg`,
          read: async () => gff.getExportBuffer(),
        };
        documents.current.set(imported.id, { source: imported, gff, edited: 1, saved: 0 });
        open(imported);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const exportText = async () => {
    if (!activeDoc || saving) return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      if (await saveDialogueText(activeDoc.source.name, exportDialogueText(activeDoc.gff.RootNode))) {
        setStatus("Dialogue text exported.");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const finishDrag = () => {
    dragging.current = undefined;
    setHover(undefined);
  };
  const acceptDrop = (event: React.DragEvent, row?: TreeRow) => {
    const dragged = dragging.current;
    if (!root || !editable || saving || !dragged) return undefined;
    if (row && dragged.node === row.node && dragged.incoming?.link === row.incoming?.link) return undefined;
    const inside = !row || (row.node && dragged.kind !== row.kind);
    if (!inside && !row?.incoming) return undefined;
    const parent = inside ? (row?.node ? { kind: row.kind, node: row.node } : undefined) : row.incoming?.parent;
    if (!canMoveBranch(root, dragged, dragged.incoming, parent)) return undefined;
    const sibling = inside ? undefined : row.incoming?.link;
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY >= box.top + box.height / 2;
    return { parent, sibling, after, position: inside ? "inside" as const : after ? "after" as const : "before" as const };
  };
  const dragOver = (event: React.DragEvent, row?: TreeRow) => {
    const drop = acceptDrop(event, row);
    if (!drop) { setHover(undefined); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const key = row?.key ?? "starts";
    setHover(previous => previous?.key === key && previous.position === drop.position ? previous : { key, position: drop.position });
  };
  const drop = (event: React.DragEvent, row?: TreeRow) => {
    const dragged = dragging.current;
    const destination = acceptDrop(event, row);
    finishDrag();
    if (!dragged || !destination) return;
    event.preventDefault();
    const { parent, sibling, after } = destination;
    const incoming = moveBranch(root, dragged, dragged.incoming, parent, sibling, after);
    if (!incoming) return;
    if (parent) {
      const parentRow = tree?.rows.find(row => row.node === parent.node && !row.reference);
      if (parentRow) setCollapsed(previous => {
        const next = new Set(previous);
        next.delete(parentRow.key);
        return next;
      });
    }
    select({ kind: dragged.kind, node: dragged.node, incoming });
    change();
  };
  const tree = root ? buildTree(root) : undefined;
  let hiddenDepth: number | undefined;

  return <div className="flex h-full min-h-0 flex-col bg-panel">
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1">
      <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>Open Dialogue…</Button>
      <input ref={fileInput} type="file" accept=".dlg" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) open({ id: `picked-dlg:${crypto.randomUUID()}`, name: file.name, read: async () => new Uint8Array(await file.arrayBuffer()) });
      }} />
      <Button type="button" variant="outline" size="sm" disabled={saving || loading || !editable}
        onClick={() => textInput.current?.click()}>Import Text…</Button>
      <input ref={textInput} type="file" accept=".ink,.txt" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void importText(file);
      }} />
      {moduleSources.length > 0 && <select aria-label="Module dialogue" className={control} value=""
        onChange={event => { const next = moduleSources.find(item => item.id === event.currentTarget.value); if (next) setSelection(moduleDialogueSelection(next)); }}>
        <option value="">Open Module Dialogue…</option>
        {moduleSources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
      {activeDoc && <>
        <span className="truncate text-xs font-semibold" title={activeDoc.source.name}>
          {activeDoc.source.name}{activeDoc.edited !== activeDoc.saved && !activeDoc.source.resource ? " *" : ""}
        </span>
        <Button type="button" variant="outline" size="sm" disabled={saving || activeDoc.source.session?.data.memoryScene} title={activeDoc.source.session?.data.memoryScene ? "Use File → Save Module to save this scene." : undefined} onClick={async () => {
          setSaving(true);
          setError("");
          try {
            let saved: boolean;
            if (ProjectSession.current) {
              if (activeDoc.source.session) {
                if (!(await saveProjectScene())) return;
              } else await saveGlobalAsset(activeDoc.source.name.replace(/\.dlg$/i, "").toLowerCase(), KotOR.ResourceTypes.dlg, activeDoc.gff.getExportBuffer());
              saved = true;
            } else saved = await saveDialogueFile(activeDoc.source.name, activeDoc.gff);
            if (saved) {
              const doc = documents.current.get(activeDoc.source.id);
              doc.saved = doc.edited;
              setDocument(current => current?.source === doc.source ? { ...doc } : current);
              setStatus("Dialogue file saved.");
            }
          } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
          } finally { setSaving(false); }
        }}>{ProjectSession.current ? "Save Dialogue" : "Save Dialogue As…"}</Button>
        <Button type="button" variant="outline" size="sm" disabled={saving}
          onClick={() => void exportText()}>Export Text…</Button>
        {activeDoc.source.resource && <span className="text-xs text-muted-foreground">Included in scene saves and builds</span>}
      </>}
    </div>
    {error && <p role="alert" className="px-3 py-2 text-xs text-destructive">{error}</p>}
    {status && <p role="status" className="px-3 py-2 text-xs">{status}</p>}
    {loading && <p className="p-3 text-xs">Loading dialogue…</p>}
    {!source && <p className="p-3 text-xs text-muted-foreground">Select a .dlg file in Game Files or open one here.</p>}
    {root && tree && <fieldset disabled={!editable || saving} className="min-h-0 min-w-0 flex-1 overflow-hidden">
      <ResizablePanelGroup direction="vertical" autoSaveId="forge-dialogue-editor">
        <ResizablePanel id="dialogue-tree" defaultSize={44} minSize={18}>
          <div className="flex h-full flex-col overflow-auto">
            {tree.rows.map((row, i) => {
              if (hiddenDepth !== undefined && row.depth > hiddenDepth) return null;
              hiddenDepth = collapsed.has(row.key) ? row.depth : undefined;
              const expandable = tree.rows[i + 1]?.depth > row.depth;
              return <React.Fragment key={row.key}>
                {i === tree.unattached && <div className="border-t border-border px-2 py-2 text-xs font-semibold">Unlinked Nodes</div>}
                <div className={"relative flex min-w-0 shrink-0 items-center " + (
                    hover?.key !== row.key ? "" : hover.position === "inside" ? "bg-accent" :
                      hover.position === "before" ? "before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary" : "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary"
                  )}
                  style={{ paddingLeft: 5 + Math.min(row.depth, 18) * 12 }}
                  onDragOver={event => dragOver(event, row)} onDrop={event => drop(event, row)}>
                  {expandable ? <button type="button" className="w-5 shrink-0 text-xs"
                    aria-label={collapsed.has(row.key) ? "Expand Branch" : "Collapse Branch"}
                    aria-expanded={!collapsed.has(row.key)} onClick={() => setCollapsed(previous => {
                      const next = new Set(previous);
                      if (next.has(row.key)) next.delete(row.key);
                      else next.add(row.key);
                      return next;
                    })}>{collapsed.has(row.key) ? "▸" : "▾"}</button> : <span className="w-5 shrink-0" />}
                  <ContextMenu.Root>
                    <ContextMenu.Trigger asChild disabled={!editable || saving || !row.node}>
                      <button type="button" className={"flex min-w-0 flex-1 items-center gap-1 py-1 pr-2 text-left text-xs hover:bg-accent " +
                        (selected?.node === row.node && selected?.incoming?.link === row.incoming?.link ? "bg-accent" : "")}
                        draggable={editable && !saving && !!row.node}
                        onDragStart={event => {
                          const dragged = { kind: row.kind, node: row.node, incoming: row.incoming };
                          dragging.current = dragged;
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("application/x-forge-dialogue-node", row.key);
                        }}
                        onDragEnd={finishDrag}
                        onClick={() => { if (row.node) select({ kind: row.kind, node: row.node, incoming: row.incoming }); }}
                        disabled={!row.node}
                      >
                        {row.node && <GripVertical aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />}
                        <span className="truncate"><span className="pr-2 font-medium">{row.kind === "entry" ? "Entry" : "Reply"} {row.index}</span>
                          {row.node ? nodeText(row.node).trim() || "(empty)" : "(missing target)"}
                          {row.reference && <span className="pl-2 text-muted-foreground">↪ link</span>}
                        </span>
                      </button>
                    </ContextMenu.Trigger>
                    {editable && !saving && row.node && <ContextMenu.Portal>
                      <ContextMenu.Content className="z-50 min-w-36 rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
                        <ContextMenu.Item className={contextItem} onSelect={() => {
                          const child = addNode(root, { kind: row.kind, node: row.node });
                          setCollapsed(previous => { const next = new Set(previous); next.delete(row.key); return next; });
                          change();
                          select(child);
                        }}>Add Child {row.kind === "entry" ? "Reply" : "Entry"}</ContextMenu.Item>
                        <LinkMenu root={root} parent={{ kind: row.kind, node: row.node }} linked={target => {
                          setCollapsed(previous => { const next = new Set(previous); next.delete(row.key); return next; });
                          select(target);
                          change();
                        }} />
                        <ContextMenu.Item className={contextItem} disabled={!canShift(row.incoming, -1)}
                          onSelect={() => { if (shiftLink(row.incoming, -1)) change(); }}>Move Up</ContextMenu.Item>
                        <ContextMenu.Item className={contextItem} disabled={!canShift(row.incoming, 1)}
                          onSelect={() => { if (shiftLink(row.incoming, 1)) change(); }}>Move Down</ContextMenu.Item>
                        {row.incoming && <ContextMenu.Item className={contextItem} onSelect={() => {
                          row.incoming.owner.removeChildStruct(row.incoming.link);
                          if (selected?.incoming?.link === row.incoming.link) select({ kind: row.kind, node: row.node });
                          change();
                        }}>Unlink</ContextMenu.Item>}
                        <ContextMenu.Item className={contextItem + " text-destructive"} onSelect={() => {
                          if (confirmDelete(root, { kind: row.kind, node: row.node }, change) && selected?.node === row.node) select(undefined);
                        }}>Delete Node</ContextMenu.Item>
                      </ContextMenu.Content>
                    </ContextMenu.Portal>}
                  </ContextMenu.Root>
                  {!row.node && row.incoming && <button type="button" className="shrink-0 px-1 text-xs text-destructive" onClick={() => {
                    row.incoming.owner.removeChildStruct(row.incoming.link);
                    change();
                  }}>Remove link</button>}
                </div>
              </React.Fragment>;
            })}
            <ContextMenu.Root>
              <ContextMenu.Trigger asChild disabled={!editable || saving}>
                <div aria-label="Empty dialogue tree space" tabIndex={editable && !saving ? 0 : undefined}
                  className={"min-h-7 flex-1 " + (hover?.key === "starts" ? "bg-accent" : "")}
                  onDragOver={event => dragOver(event)} onDrop={event => drop(event)} />
              </ContextMenu.Trigger>
              {editable && !saving && <ContextMenu.Portal>
                <ContextMenu.Content className="z-50 min-w-36 rounded border border-border bg-popover p-1 text-popover-foreground shadow-md">
                  <ContextMenu.Item className={contextItem} onSelect={() => {
                    select(addNode(root));
                    change();
                  }}>Add Starting Entry</ContextMenu.Item>
                  <LinkMenu root={root} linked={target => {
                    select(target);
                    change();
                  }} />
                </ContextMenu.Content>
              </ContextMenu.Portal>}
            </ContextMenu.Root>
          </div>
        </ResizablePanel>
        <ResizableHandle aria-label="Resize dialogue tree and node editor" />
        <ResizablePanel id="dialogue-node" defaultSize={56} minSize={18}>
          <div className="h-full overflow-auto">
            {selected ? <NodeDetails key={selected.incoming?.link.uuid ?? selected.node.uuid} root={root} selected={selected}
              change={change} select={select} active={active} source={activeDoc!.source} lipDrafts={lipDrafts.current} /> : <p className="p-3 text-xs text-muted-foreground">Select a node to edit it.</p>}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </fieldset>}
  </div>;
}
