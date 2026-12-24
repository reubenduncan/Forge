import { SelectionKind } from "@/apps/forge/store/forgeStore";

/** True for module container files opened as a module (.mod / .rim). */
export function isModuleContainer(ext: string): boolean {
  const e = ext.toLowerCase();
  return e === "mod" || e === "rim";
}

/** True for archive files that should be expandable like folders (bif, erf, mod, rim). */
export function isArchiveContainer(ext: string): boolean {
  const e = ext.toLowerCase();
  return e === "bif" || e === "erf" || e === "mod" || e === "rim";
}

const TEMPLATE_KINDS: Record<string, SelectionKind> = {
  utc: "creature",
  utd: "door",
  ute: "encounter",
  uti: "item",
  utm: "store",
  utp: "placeable",
  uts: "sound",
  utt: "trigger",
  utw: "waypoint",
};

const GFF_EXTS = new Set([
  "ifo", "are", "git", "gff", "dlg", "jrl", "fac", "gui", "bic",
  "pth", "itp", "gvt", "gic", "ptm", "ptt", "dft",
]);
const MODEL_EXTS = new Set(["mdl", "mdx"]);
const TEXTURE_EXTS = new Set(["tpc", "tga", "dds", "png", "jpg", "jpeg"]);

/** Maps a file extension to the inspector selection kind. */
export function mapExtToSelectionKind(ext: string): SelectionKind {
  const e = ext.toLowerCase();
  if (TEMPLATE_KINDS[e]) return TEMPLATE_KINDS[e];
  if (GFF_EXTS.has(e)) return "gff";
  if (MODEL_EXTS.has(e)) return "model";
  if (TEXTURE_EXTS.has(e)) return "texture";
  return "resource";
}


/** Resolve a module archive row to the main file of its module. */
export function moduleArchiveSource(entry: { name: string; path: string; ext: string }) {
  const ext = entry.ext.toLowerCase();
  if (ext !== "mod" && ext !== "rim") return undefined;
  const companion = ext === "rim" && /_s\.rim$/i.test(entry.name);
  return {
    path: companion ? entry.path.replace(/_s(\.rim)$/i, "$1") : entry.path,
    name: entry.name.replace(companion ? /_s\.rim$/i : /\.[^.]+$/, ""),
    container: ext,
  } as const;
}
