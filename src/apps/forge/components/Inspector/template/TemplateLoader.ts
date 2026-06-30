import * as KotOR from "@/KotOR";

const templateCache = new Map<string, KotOR.GFFObject>();

/** Resolve the engine ResourceTypes enum for a template SelectionKind. */
export function templateKindToResType(kind: string): number | null {
  const map: Record<string, number> = {
    creature: KotOR.ResourceTypes.utc,
    door: KotOR.ResourceTypes.utd,
    placeable: KotOR.ResourceTypes.utp,
    item: KotOR.ResourceTypes.uti,
    trigger: KotOR.ResourceTypes.utt,
    waypoint: KotOR.ResourceTypes.utw,
    sound: KotOR.ResourceTypes.uts,
    store: KotOR.ResourceTypes.utm,
    encounter: KotOR.ResourceTypes.ute,
  };
  return map[kind] ?? null;
}

/**
 * Load a template GFFObject by reading its raw file via GameFileSystem.
 * Caches by absolute path.
 */
export async function loadTemplateGFF(path: string): Promise<KotOR.GFFObject | null> {
  const cached = templateCache.get(path);
  if (cached) return cached;

  try {
    const buffer = await KotOR.GameFileSystem.readFile(path);
    if (!buffer || buffer.byteLength === 0) return null;
    const gff = new KotOR.GFFObject(buffer);
    templateCache.set(path, gff);
    return gff;
  } catch (err) {
    console.error("TemplateLoader: failed to load", path, err);
    return null;
  }
}

/**
 * Load a template GFF by ResourceLoader (resref + type) — used for
 * blueprint loading from within a module archive.
 */
export async function loadTemplateByResRef(
  resType: number,
  resRef: string
): Promise<KotOR.GFFObject | null> {
  try {
    const buffer = await KotOR.ResourceLoader.loadResource(resType, resRef);
    if (!buffer) return null;
    return new KotOR.GFFObject(buffer);
  } catch (err) {
    console.error("TemplateLoader: failed to load", resRef, err);
    return null;
  }
}

export function clearTemplateCache() {
  templateCache.clear();
}
