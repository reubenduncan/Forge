import * as KotOR from "@/KotOR";
import type { ForgeSelection } from "@/apps/forge/store/forgeStore";
import type { ArchiveEntry } from "./archiveTypes";
import { getArchiveProvider } from "./archiveProvider";

export type ResourceEntry = Pick<ArchiveEntry, "name" | "path" | "ext"> & Partial<ArchiveEntry> & {
  isArchiveEntry?: boolean;
};

export function readSelectedResource(entry: ResourceEntry) {
  return entry.isArchiveEntry
    ? getArchiveProvider().readResource(entry as ArchiveEntry)
    : KotOR.GameFileSystem.readFile(entry.path);
}

export function selectionResource(selection: ForgeSelection | null) {
  const entry = selection?.data as ResourceEntry | undefined;
  return entry?.path && entry.name && entry.ext ? entry : undefined;
}

export async function readModelPair(entry: ResourceEntry) {
  const extension = entry.ext.toLowerCase();
  const other = extension === "mdl" ? "mdx" : "mdl";
  const resref = entry.resRef ?? entry.name.replace(/\.[^.]+$/, "").toLowerCase();
  const sister = async () => {
    if (entry.isArchiveEntry) {
      const provider = getArchiveProvider();
      const contents = await provider.listContents(entry.archivePath, entry.archiveType);
      const matching = contents.find(resource => resource.ext === other && resource.resRef.toLowerCase() === resref.toLowerCase());
      if (matching) return provider.readResource(matching);
    } else {
      const bytes = await KotOR.GameFileSystem.readFile(entry.path.replace(/\.[^.]+$/, `.${other}`)).catch((): undefined => undefined);
      if (bytes) return bytes;
    }
    return KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes[other], resref.toLowerCase());
  };
  const [selected, companion] = await Promise.all([readSelectedResource(entry), sister()]);
  const [mdl, mdx] = extension === "mdl" ? [selected, companion] : [companion, selected];
  if (!mdl?.length || !mdx) throw new Error("This model needs a matching MDL and MDX pair.");
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
}
