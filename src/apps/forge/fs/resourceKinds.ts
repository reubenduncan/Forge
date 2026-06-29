import { SelectionKind } from "@/apps/forge/store/forgeStore";

/** True for module container files opened as a module (.mod / .rim). */
export function isModuleContainer(ext: string): boolean {
  const e = ext.toLowerCase();
  return e === "mod" || e === "rim";
}

const TEMPLATE_KINDS: Record<string, SelectionKind> = {
  utc: "creature",
  utd: "door",
  ute: "encounter",
  uti: "resource", // items have no scene object; inspected as a template
  utm: "store",
  utp: "placeable",
  uts: "sound",
  utt: "trigger",
  utw: "waypoint",
};

const GFF_EXTS = new Set(["ifo", "are", "git", "gff", "dlg", "jrl", "fac", "gui", "bic"]);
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
