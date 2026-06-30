import type { ArchiveReader, ArchiveEntry } from "@/apps/forge/fs/archiveTypes";

const MOCK_ARCHIVES: Record<string, ArchiveEntry[]> = {
  "data/2da.bif": [
    mk("data/2da.bif", "bif", "appearance", "2da", 2017),
    mk("data/2da.bif", "bif", "heads", "2da", 2017),
    mk("data/2da.bif", "bif", "portraits", "2da", 2017),
    mk("data/2da.bif", "bif", "spells", "2da", 2017),
    mk("data/2da.bif", "bif", "feats", "2da", 2017),
  ],
  "data/models.bif": [
    mk("data/models.bif", "bif", "p_kano", "mdl", 2002),
    mk("data/models.bif", "bif", "p_kano", "mdx", 3008),
    mk("data/models.bif", "bif", "m_peragus", "mdl", 2002),
    mk("data/models.bif", "bif", "m_peragus", "mdx", 3008),
  ],
  "data/templates.bif": [
    mk("data/templates.bif", "bif", "n_sword01", "uti", 2025),
    mk("data/templates.bif", "bif", "n_armor01", "uti", 2025),
    mk("data/templates.bif", "bif", "c_generic", "utc", 2027),
    mk("data/templates.bif", "bif", "d_simple", "utd", 2042),
    mk("data/templates.bif", "bif", "p_box01", "utp", 2044),
  ],
  "data/textures.bif": [
    mk("data/textures.bif", "bif", "grass01", "tpc", 3007),
    mk("data/textures.bif", "bif", "stonewall", "tpc", 3007),
    mk("data/textures.bif", "bif", "skybox01", "tpc", 3007),
  ],
  "modules/end_m01aa.mod": [
    mk("modules/end_m01aa.mod", "mod", "end_m01aa", "ifo", 2014),
    mk("modules/end_m01aa.mod", "mod", "end_m01aa", "are", 2012),
    mk("modules/end_m01aa.mod", "mod", "end_m01aa", "git", 2023),
    mk("modules/end_m01aa.mod", "mod", "n_sword01", "uti", 2025),
    mk("modules/end_m01aa.mod", "mod", "c_generic", "utc", 2027),
    mk("modules/end_m01aa.mod", "mod", "end_m01aa", "lyt", 3000),
  ],
  "modules/tar_m02aa.mod": [
    mk("modules/tar_m02aa.mod", "mod", "tar_m02aa", "ifo", 2014),
    mk("modules/tar_m02aa.mod", "mod", "tar_m02aa", "are", 2012),
    mk("modules/tar_m02aa.mod", "mod", "tar_m02aa", "git", 2023),
    mk("modules/tar_m02aa.mod", "mod", "p_kano", "utc", 2027),
    mk("modules/tar_m02aa.mod", "mod", "p_kano", "utp", 2044),
  ],
  "modules/m12aa.rim": [
    mk("modules/m12aa.rim", "rim", "m12aa", "ifo", 2014),
    mk("modules/m12aa.rim", "rim", "m12aa", "are", 2012),
    mk("modules/m12aa.rim", "rim", "m12aa", "git", 2023),
    mk("modules/m12aa.rim", "rim", "d_simple", "utd", 2042),
  ],
  "lips/localization.mod": [
    mk("lips/localization.mod", "mod", "localization", "dlg", 2029),
    mk("lips/localization.mod", "mod", "localization", "gff", 2037),
  ],
};

function mk(
  archivePath: string,
  archiveType: string,
  resRef: string,
  ext: string,
  resType: number,
): ArchiveEntry {
  const name = `${resRef}.${ext}`;
  return {
    archivePath,
    archiveType: archiveType as any,
    resRef,
    ext,
    name,
    path: `${archivePath}/${name}`,
    resType,
    resId: 0,
    offset: 0,
    size: 0,
  };
}

export class MockArchiveReader implements ArchiveReader {
  async listContents(archivePath: string, _archiveType: any): Promise<ArchiveEntry[]> {
    return MOCK_ARCHIVES[archivePath] ?? [];
  }

  async readResource(_entry: ArchiveEntry): Promise<Uint8Array> {
    return new Uint8Array(0);
  }
}
