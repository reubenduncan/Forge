import { listModuleAssets, readModuleAsset } from "@/apps/forge/module/moduleAssets";
import * as KotOR from "@/KotOR";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { fileExists, writeFile, type ExportTarget } from "@/apps/forge/helpers/AssetExtraction";
import { readSelectedResource, selectionResource } from "@/apps/forge/fs/selectedResource";
import type { ForgeSelection } from "@/apps/forge/store/forgeStore";

export interface JournalSource {
  id: string;
  name: string;
  session?: ModuleSession;
  resref?: string;
  read: () => Promise<Uint8Array>;
}

export function selectedJournal(selection: ForgeSelection | null): JournalSource | undefined {
  const entry = selectionResource(selection);
  if (entry?.ext.toLowerCase() !== "jrl") return undefined;
  const session = ModuleSession.current;
  const modulePath = session?.payload.modulePath as string | undefined;
  const normalize = (path: string) => path.replace(/\\/g, "/").toLowerCase();
  const inScene = entry.moduleAsset || (entry.isArchiveEntry && modulePath && [
    modulePath, modulePath.replace(/\.(rim|mod)$/i, "_s.rim"),
  ].some(path => normalize(path) === normalize(entry.archivePath)));
  return {
    id: inScene ? `module-jrl:${entry.resRef.toLowerCase()}` : selection.id,
    name: entry.name,
    session: inScene ? session : undefined,
    resref: inScene ? entry.resRef.toLowerCase() : undefined,
    read: () => readSelectedResource(entry),
  };
}

export function listModuleJournals(session: ModuleSession) {
  return listModuleAssets(session).filter(asset => asset.ext === "jrl").map(({ resref, name, type }) => ({
    id: `module-jrl:${resref}`, name, session, resref,
    read: () => readModuleAsset(resref, type),
  }));
}

export async function loadJournal(source: JournalSource) {
  const edited = source.session?.editedResources.get(resourceKey(source.resref, KotOR.ResourceTypes.jrl));
  if (edited) return edited.gff;
  const bytes = await source.read();
  if (!bytes || bytes.length < 56 || new TextDecoder().decode(bytes.subarray(0, 4)).trim() !== "JRL") {
    throw new Error("This file is not a KotOR journal.");
  }
  const gff = new KotOR.GFFObject(bytes);
  if (!gff.RootNode) throw new Error("The journal has no root structure.");
  return gff;
}

export function updateModuleJournal(source: JournalSource, gff: KotOR.GFFObject) {
  const { session, resref } = source;
  if (!session || session !== ModuleSession.current || !resref) return;
  const type = KotOR.ResourceTypes.jrl;
  const key = resourceKey(resref, type);
  session.editedResources.set(key, { resref, type, gff, part: session.editedResources.get(key)?.part });
  session.revision++;
}

export async function exportJournal(name: string, gff: KotOR.GFFObject) {
  if (!/^[a-z0-9_]{1,16}\.jrl$/i.test(name)) throw new Error("The journal filename must be a valid KotOR ResRef.");
  return writeJournalFile(name, gff.getExportBuffer(), "Save Journal File");
}

export function saveJournalYaml(name: string, yaml: string) {
  const filename = name.replace(/\.jrl$/i, "").replace(/[^a-z0-9_-]/gi, "_");
  return writeJournalFile(`${filename || "journal"}.yaml`, new TextEncoder().encode(yaml), "Export Journal YAML");
}

async function writeJournalFile(name: string, bytes: Uint8Array, title: string) {
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title });
  if (!directory?.path && !directory?.handle) return false;
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  if (await fileExists(name, target) && !window.confirm(`Replace ${name}?`)) return false;
  await writeFile(name, bytes, target);
  return true;
}
