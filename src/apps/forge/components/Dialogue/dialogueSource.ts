import * as KotOR from "@/KotOR";
import type { ForgeSelection } from "@/apps/forge/store/forgeStore";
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

export function selectedDialogue(selection: ForgeSelection): DialogueSource | undefined {
  const data = selection.data as (ArchiveEntry & { isArchiveEntry?: boolean }) | undefined;
  if (data?.ext?.toLowerCase() !== "dlg") return undefined;
  const session = ModuleSession.current;
  const modulePath = session?.payload.modulePath as string | undefined;
  const current = modulePath && [
    modulePath, modulePath.replace(/\.rim$/i, "_s.rim"), modulePath.replace(/\.(rim|mod)$/i, "_dlg.erf"),
  ].map(normalize).includes(normalize(data.archivePath ?? ""));
  return {
    id: current ? `module-dlg:${data.resRef}` : selection.id, name: data.name,
    session: current ? session : undefined, resource: current ? data.resRef : undefined,
    read: () => data.isArchiveEntry ? getArchiveProvider().readResource(data) : KotOR.GameFileSystem.readFile(data.path),
  };
}

export function moduleDialogues(session: ModuleSession) {
  const names = new Map<string, DialogueSource>();
  const archive = session.payload.archive;
  const scene = getSceneController().module;
  const archives: (KotOR.RIMObject | KotOR.ERFObject)[] = (scene?.area.git === session.payload.git ? scene.archives : undefined) ?? session.payload.archives ?? [
    ...(archive ? [archive] : []), ...(session.payload.dialogueArchive ? [session.payload.dialogueArchive] : []),
  ];
  for (const archive of archives) {
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    for (const entry of entries) {
      if (entry.resType !== KotOR.ResourceTypes.dlg || names.has(entry.resRef)) continue;
      const resref = entry.resRef;
      names.set(resref, {
        id: `module-dlg:${resref}`, name: `${resref}.dlg`, session, resource: resref,
        read: () => archive.getResourceBufferByResRef(resref, KotOR.ResourceTypes.dlg),
      });
    }
  }
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name));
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
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Save Dialogue File" });
  if (!directory?.path && !directory?.handle) return false;
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  if (await fileExists(name, target) && !window.confirm(`Replace ${name}?`)) return false;
  await writeFile(name, gff.getExportBuffer(), target);
  return true;
}
