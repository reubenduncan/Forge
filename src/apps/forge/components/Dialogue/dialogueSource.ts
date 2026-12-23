import { readSelectedResource } from "@/apps/forge/fs/selectedResource";
import { useEffect, useReducer } from "react";
import * as KotOR from "@/KotOR";
import { useForgeStore, type ForgeSelection } from "@/apps/forge/store/forgeStore";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import { getArchiveProvider } from "@/apps/forge/fs/archiveProvider";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";

export interface DialogueSource {
  id: string;
  name: string;
  session?: ModuleSession | null;
  resource?: string;
  read: () => Promise<Uint8Array>;
}

let inspectedDialogue: { source: DialogueSource; gff: KotOR.GFFObject } | undefined;
const inspectionListeners = new Set<() => void>();

export function getInspectedDialogue(source: DialogueSource) {
  return inspectedDialogue?.source.id === source.id && inspectedDialogue.source.session === source.session
    ? inspectedDialogue.gff : undefined;
}

export function publishDialogueInspection(source: DialogueSource, gff: KotOR.GFFObject) {
  inspectedDialogue = { source, gff };
  for (const listener of inspectionListeners) listener();
}

export function subscribeToDialogueInspection(listener: () => void) {
  inspectionListeners.add(listener);
  return () => { inspectionListeners.delete(listener); };
}

function normalize(path: string) {
  return path.replace(/\\/g, "/").toLowerCase();
}

function belongsToModule(entry: ArchiveEntry, session: ModuleSession | null) {
  const modulePath = session?.payload.modulePath as string | undefined;
  return !!modulePath && [
    modulePath, modulePath.replace(/\.(rim|mod)$/i, "_s.rim"), modulePath.replace(/\.(rim|mod)$/i, "_dlg.erf"),
  ].map(normalize).includes(normalize(entry.archivePath ?? ""));
}

export function selectedDialogue(selection: ForgeSelection): DialogueSource | undefined {
  const session = ModuleSession.current;
  if (selection.id.startsWith("module-dlg:")) {
    return session ? moduleDialogues(session).find(source => source.id === selection.id) : undefined;
  }
  const data = selection.data as (ArchiveEntry & { isArchiveEntry?: boolean }) | undefined;
  if (data?.ext?.toLowerCase() !== "dlg") return undefined;
  const current = belongsToModule(data, session);
  if (current && session.retiredResources.has(resourceKey(data.resRef, KotOR.ResourceTypes.dlg))) return undefined;
  return {
    id: current ? `module-dlg:${data.resRef.toLowerCase()}` : selection.id, name: data.name,
    session: current ? session : undefined, resource: current ? data.resRef.toLowerCase() : undefined,
    read: () => readSelectedResource(data),
  };
}

function moduleDialogueSource(session: ModuleSession, resref: string, read: DialogueSource["read"]): DialogueSource {
  return { id: `module-dlg:${resref}`, name: `${resref}.dlg`, session, resource: resref, read };
}

export function moduleDialogueSelection(source: DialogueSource): ForgeSelection {
  return { kind: "gff", id: source.id, label: source.name };
}

export function useModuleDialogues() {
  const [, refresh] = useReducer(value => value + 1, 0);
  useEffect(() => {
    const controller = getSceneController();
    controller.addEventListener("onModuleLoaded", refresh);
    return () => { controller.removeEventListener("onModuleLoaded", refresh); };
  }, []);
  return ModuleSession.current ? moduleDialogues(ModuleSession.current) : [];
}

export function moduleDialogues(session: ModuleSession) {
  const names = new Map<string, DialogueSource>();
  const archive = session.payload.archive;
  const scene = getSceneController().module;
  const archives: (KotOR.RIMObject | KotOR.ERFObject)[] = (scene && scene.area.git === session.payload.git ? scene.archives : undefined) ?? session.payload.archives ?? [
    ...(archive ? [archive] : []), ...(session.payload.dialogueArchive ? [session.payload.dialogueArchive] : []),
  ];
  for (const archive of archives) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const entry of entries) {
      const resref = entry.resRef.toLowerCase();
      if (entry.resType !== KotOR.ResourceTypes.dlg || names.has(resref) || session.retiredResources.has(resourceKey(resref, entry.resType))) continue;
      names.set(resref, moduleDialogueSource(session, resref, () =>
        archive.getResourceBufferByResRef(entry.resRef, KotOR.ResourceTypes.dlg)));
    }
  }
  for (const { resref, type, gff } of session.editedResources.values()) {
    if (type !== KotOR.ResourceTypes.dlg || names.has(resref.toLowerCase())) continue;
    names.set(resref.toLowerCase(), moduleDialogueSource(session, resref.toLowerCase(), async () => gff.getExportBuffer()));
  }
  for (const [key, { resref, type, buffer }] of session.importedResources) {
    if (type === KotOR.ResourceTypes.dlg && !names.has(resref) && !session.retiredResources.has(key)) {
      names.set(resref, moduleDialogueSource(session, resref, async () => buffer));
    }
  }
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function editableSession() {
  const session = ModuleSession.current;
  const scene = getSceneController().module;
  if (useForgeStore.getState().playMode || !session || !scene || scene.area.git !== session.payload.git) {
    throw new Error("Wait for the scene to finish loading and exit play mode before editing dialogues.");
  }
  return session;
}

function dialogueKey(resref: string) {
  return resourceKey(resref, KotOR.ResourceTypes.dlg);
}

function uniqueDialogueName(session: ModuleSession, base: string) {
  const used = new Set(moduleDialogues(session).map(source => source.resource));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = `_${i}`;
    const name = base.slice(0, 16 - suffix.length) + suffix;
    if (!used.has(name)) return name;
  }
}

function updateDialogueList(session: ModuleSession, selected?: string, retired?: string) {
  const store = useForgeStore.getState();
  if (inspectedDialogue?.source.session === session && inspectedDialogue.source.resource === retired) {
    inspectedDialogue = undefined;
  }
  store.setModuleData({ ...session.data });
  if (selected) {
    store.setSelection({ kind: "gff", id: `module-dlg:${selected}`, label: `${selected}.dlg` });
  } else if (retired && selectedDialogueId(store.selection, session) === `module-dlg:${retired}`) {
    store.clearSelection();
  }
}

function selectedDialogueId(selection: ForgeSelection | null, session: ModuleSession) {
  if (!selection) return undefined;
  if (selection.id.startsWith("module-dlg:")) return selection.id;
  const entry = selection.data as ArchiveEntry | undefined;
  return entry?.ext === "dlg" && belongsToModule(entry, session) ? `module-dlg:${entry.resRef.toLowerCase()}` : undefined;
}

function addModuleDialogue(session: ModuleSession, resref: string, gff: KotOR.GFFObject) {
  const key = dialogueKey(resref);
  const retired = session.retiredResources.has(key);
  const add = () => {
    session.retiredResources.delete(key);
    session.editedResources.set(key, { resref, type: KotOR.ResourceTypes.dlg, gff });
    updateDialogueList(session, resref);
  };
  add();
  session.history.record({
    label: `Add ${resref}.dlg`,
    undo: () => {
      session.editedResources.delete(key);
      if (retired) session.retiredResources.add(key);
      updateDialogueList(session, undefined, resref);
    },
    redo: add,
  });
}

export function blankDialogue() {
  const gff = new KotOR.GFFObject();
  gff.FileType = "DLG ";
  const dt = KotOR.GFFDataType;
  for (const label of ["EntryList", "ReplyList", "StartingList", "StuntList"]) {
    gff.addField(new KotOR.GFFField(dt.LIST, label));
  }
  for (const label of ["DelayEntry", "DelayReply", "NumWords"]) {
    gff.addField(new KotOR.GFFField(dt.DWORD, label)).setValue(0);
  }
  gff.addField(new KotOR.GFFField(dt.BYTE, "PreventZoomIn")).setValue(0);
  for (const label of ["EndConversation", "EndConverAbort"]) {
    gff.addField(new KotOR.GFFField(dt.RESREF, label)).setValue("");
  }
  return gff;
}

export function createModuleDialogue() {
  const session = editableSession();
  addModuleDialogue(session, uniqueDialogueName(session, "new_dialogue"), blankDialogue());
}

function currentDialogue(source: DialogueSource) {
  const session = editableSession();
  const current = source.session === session && moduleDialogues(session).find(item => item.id === source.id);
  if (!current) throw new Error("This dialogue is no longer in the active scene.");
  return { session, current };
}

export async function duplicateModuleDialogue(source: DialogueSource) {
  const { session, current } = currentDialogue(source);
  const gff = await loadDialogue(current);
  currentDialogue(source);
  const name = uniqueDialogueName(session, `${current.resource.slice(0, 11)}_copy`);
  addModuleDialogue(session, name, new KotOR.GFFObject(gff.getExportBuffer()));
}

export async function renameModuleDialogue(source: DialogueSource, name: string) {
  const { session, current } = currentDialogue(source);
  const from = current.resource;
  const to = name.trim().replace(/\.dlg$/i, "").toLowerCase();
  if (!/^[a-z0-9_]{1,16}$/.test(to)) throw new Error("Use 1–16 letters, numbers, or underscores.");
  if (from === to) return;
  const gff = await loadDialogue(current);
  currentDialogue(source);
  if (moduleDialogues(session).some(item => item.resource === to)) {
    throw new Error(`This module already contains ${to}.dlg.`);
  }

  const type = KotOR.ResourceTypes.dlg;
  const part = session.editedResources.get(dialogueKey(from))?.part ??
    (session.payload.dialogueArchive?.hasResource(from, type) ? "dialogue" : undefined);
  const move = (previous: string, next: string) => {
    const previousKey = dialogueKey(previous);
    const edit = session.editedResources.get(previousKey);
    session.editedResources.delete(previousKey);
    session.retiredResources.add(previousKey);
    session.retiredResources.delete(dialogueKey(next));
    session.editedResources.set(dialogueKey(next), { resref: next, type, gff: edit?.gff ?? gff, part });
    updateDialogueList(session, next, previous);
  };
  move(from, to);
  session.history.record({
    label: `Rename ${from}.dlg to ${to}.dlg`,
    undo: () => move(to, from),
    redo: () => move(from, to),
  });
}

export function removeModuleDialogue(source: DialogueSource) {
  const { session, current } = currentDialogue(source);
  const key = dialogueKey(current.resource);
  let edit = session.editedResources.get(key);
  const remove = () => {
    edit = session.editedResources.get(key);
    session.editedResources.delete(key);
    session.retiredResources.add(key);
    updateDialogueList(session, undefined, current.resource);
  };
  remove();
  session.history.record({
    label: `Remove ${current.name}`,
    undo: () => {
      session.retiredResources.delete(key);
      if (edit) session.editedResources.set(key, edit);
      updateDialogueList(session, current.resource);
    },
    redo: remove,
  });
}

export async function loadDialogue(source: DialogueSource) {
  const edited = source.resource && source.session?.editedResources.get(resourceKey(source.resource, KotOR.ResourceTypes.dlg));
  if (edited) return edited.gff;
  const bytes = await source.read();
  if (!bytes?.length) throw new Error("This dialogue is empty.");
  const gff = new KotOR.GFFObject(bytes);
  if (gff.FileType.trim() !== "DLG") throw new Error("This file is not a KotOR dialogue.");
  return gff;
}

export async function saveDialogueFile(name: string, gff: KotOR.GFFObject) {
  if (!/^[a-z0-9_]{1,16}\.dlg$/i.test(name)) throw new Error("Use a valid dialogue resource filename.");
  return writeDialogueFile(name, gff.getExportBuffer(), "Save Dialogue File");
}

export function saveDialogueText(name: string, text: string) {
  const base = name.replace(/\.dlg$/i, "").replace(/[^a-z0-9_-]/gi, "_") || "dialogue";
  return writeDialogueFile(`${base}.ink`, new TextEncoder().encode(text), "Export Dialogue Text");
}

async function writeDialogueFile(name: string, buffer: Uint8Array, title: string) {
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title });
  if (!directory?.path && !directory?.handle) return false;
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  if (await fileExists(name, target) && !window.confirm(`Replace ${name}?`)) return false;
  await writeFile(name, buffer, target);
  return true;
}
