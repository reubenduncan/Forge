export type ArchiveType = "bif" | "erf" | "rim" | "mod";

/** A single resource entry inside an archive (BIF, ERF, RIM, or MOD). */
export interface ArchiveEntry {
  /** Path of the archive file itself, relative to game root. */
  archivePath: string;
  /** Which archive format. */
  archiveType: ArchiveType;
  /** ResRef (from KEY file for BIF, or embedded in ERF/RIM). */
  resRef: string;
  /** File extension (derived from numeric resType via ResourceTypes). */
  ext: string;
  /** Display name: resRef.ext */
  name: string;
  /** Virtual path used as a selection id: "archivePath/resRef.ext" */
  path: string;
  /** Numeric resource type from the archive (matches ResourceTypes). */
  resType: number;
  /** Resource ID (used for BIF KEY lookup). */
  resId: number;
  /** Offset of this resource's data within the archive file. */
  offset: number;
  /** Size of this resource in bytes. */
  size: number;
}

export interface ArchiveReader {
  /** Lists all resources inside an archive. */
  listContents(archivePath: string, archiveType: ArchiveType, refresh?: boolean): Promise<ArchiveEntry[]>;

  /** Reads a single resource's raw buffer from the archive. */
  readResource(entry: ArchiveEntry): Promise<Uint8Array>;
}

/** Maps a file extension to the archive type. */
export function extToArchiveType(ext: string): ArchiveType | null {
  const e = ext.toLowerCase();
  if (e === "bif") return "bif";
  if (e === "mod") return "mod";
  if (e === "rim") return "rim";
  if (e === "erf") return "erf";
  return null;
}
