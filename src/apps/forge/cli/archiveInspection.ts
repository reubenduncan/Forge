import { ERFObject } from "@/resource/ERFObject";
import { RIMObject } from "@/resource/RIMObject";
import { ResourceTypes as RT } from "@/resource/ResourceTypes";
import { isBinaryGff } from "@/apps/forge/project/gffJson";
import { resourceKey } from "@/apps/forge/module/moduleResource";
import { GFFObject } from "@/resource/GFFObject";

export async function inspectArchives(archives: ReadonlyMap<string, Uint8Array>) {
  const modules = new Map<string, Map<string, { resref: string; type: string; bytes: Uint8Array }>>();
  const decoder = new TextDecoder();
  for (const [path, bytes] of archives) {
    const match = /^build\/modules\/([a-z0-9_]+)\.(mod|rim)$/.exec(path);
    if (!match) continue;
    const [, stem, extension] = match;
    const module = extension === "rim" && stem.endsWith("_s") && archives.has(`build/modules/${stem.slice(0, -2)}.rim`)
      ? stem.slice(0, -2) : stem;
    const expected = extension === "rim" ? "RIM V1.0" : "MOD V1.0";
    if (decoder.decode(bytes.subarray(0, 8)) !== expected) throw new Error(`Invalid archive header in ${path}.`);
    const archive = await (extension === "rim" ? new RIMObject(bytes) : new ERFObject(bytes)).load();
    const keys = archive instanceof RIMObject ? archive.resources : archive.keyList;
    let resources = modules.get(module);
    if (!resources) {
      resources = new Map();
      modules.set(module, resources);
    }
    for (const key of keys) {
      const { resRef, resType } = key;
      const identity = resourceKey(resRef, resType);
      if (resources.has(identity)) throw new Error(`Duplicate packaged resource ${resRef} in ${module}.`);
      const buffer = await archive.getResourceBufferByResRef(resRef, resType);
      if (resType === RT.ncs && decoder.decode(buffer.subarray(0, 8)) !== "NCS V1.0") {
        throw new Error(`Invalid bytecode in ${module}/${resRef}.ncs.`);
      }
      resources.set(identity, { resref: resRef.toLowerCase(), type: RT.getKeyByValue(resType) || String(resType), bytes: buffer });
    }
  }
  const result: { module: string; resref: string; type: string }[] = [];
  for (const [module, resources] of modules) {
    const ifo = resources.get(resourceKey("module", RT.ifo))?.bytes;
    if (!ifo || !isBinaryGff(ifo)) throw new Error(`Invalid or missing module.ifo in ${module}.`);
    const area = new GFFObject(ifo).RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue();
    for (const type of [RT.are, RT.git]) {
      const file = area && resources.get(resourceKey(area, type))?.bytes;
      if (!file || !isBinaryGff(file)) throw new Error(`Missing or invalid entry area ${RT.getKeyByValue(type)} in ${module}.`);
      new GFFObject(file);
    }
    for (const { resref, type } of resources.values()) result.push({ module, resref, type });
  }
  return result;
}
