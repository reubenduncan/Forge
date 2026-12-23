import * as KotOR from "@/KotOR";
import { ZIPObject } from "@/resource/ZIPObject";
import { TXI } from "@/resource/TXI";
import { gameResourceDependencies, gameResourceResref } from "@/apps/forge/fs/gameResourceDependencies";
import { readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { modelDependencies } from "./AssetExtraction";
import { ddsToTga, tpcToTga } from "./extractGameTexture";

function resourceName(value: string) {
  const name = value?.trim().toLowerCase();
  return name !== "null" && /^[a-z0-9_-]{1,32}$/.test(name ?? "") ? name : undefined;
}

/** Build a self-contained model ZIP with native models, TGA textures and TXI metadata. */
export async function extractGameModel(entry: ResourceEntry) {
  const primary = gameResourceResref(entry);
  const selectedExtension = entry.ext.toLowerCase();
  const read = gameResourceDependencies(entry);
  const files = new Map<string, Uint8Array>();
  const missing = new Set<string>();
  const visited = new Set<string>();
  const textures = new Set<string>();
  const selected = await readSelectedResource(entry);
  const fetch = async (name: string, ext: string) => {
    if (name === primary && ext === selectedExtension) return selected;
    return read(name, ext);
  };
  const optional = async (name: string, ext: string) => {
    const buffer = await read(name, ext);
    if (buffer !== undefined) files.set(`${name}.${ext}`, buffer);
    return buffer;
  };

  const visitModel = async (ref: string) => {
    const name = resourceName(ref);
    if (!name || visited.has(name)) return;
    visited.add(name);
    const [mdl, mdx] = await Promise.all([fetch(name, "mdl"), fetch(name, "mdx")]);
    if (mdl !== undefined) files.set(`${name}.mdl`, mdl);
    if (mdx !== undefined) files.set(`${name}.mdx`, mdx);
    if (!mdl?.length || mdx === undefined) {
      if (!mdl?.length) missing.add(`${name}.mdl`);
      if (mdx === undefined) missing.add(`${name}.mdx`);
      if (name === primary) throw new Error(`Could not locate the matching MDL/MDX pair for ${entry.name}.`);
      return;
    }
    await Promise.all([
      optional(name, "wok"), optional(name, "pwk"), optional(name, "dwk"),
      ...[0, 1, 2].map(index => optional(`${name}${index}`, "dwk")),
      optional(name, "mat"),
    ]);
    try {
      const model = KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
      const dependencies = modelDependencies(model);
      for (const texture of dependencies.textures) {
        const normalized = resourceName(texture);
        if (normalized) textures.add(normalized);
      }
      for (const dependency of dependencies.models) await visitModel(dependency);
    } catch (error) {
      missing.add(`${name}.mdl dependency scan: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await visitModel(primary);
  // Set iteration also visits bump/environment maps discovered in TXI data.
  for (const name of textures) {
    const [tga, tpc, txi] = await Promise.all([read(name, "tga"), read(name, "tpc"), read(name, "txi")]);
    let embedded: string | undefined;
    if (tga?.length) {
      files.set(`${name}.tga`, tga);
    } else if (tpc?.length) {
      try {
        const texture = new KotOR.TPCObject({ filename: name, file: tpc, pack: 0 });
        embedded = texture.getTXIData();
        files.set(`${name}.tga`, tpcToTga(texture, txi));
      } catch (error) {
        files.set(`${name}.tpc`, tpc);
        missing.add(`${name}.tga conversion failed (original TPC included): ${String(error)}`);
      }
    } else {
      const dds = await read(name, "dds");
      if (dds?.length) {
        try {
          files.set(`${name}.tga`, ddsToTga(dds));
        } catch (error) {
          files.set(`${name}.dds`, dds);
          missing.add(`${name}.tga conversion failed (original DDS included): ${String(error)}`);
        }
      } else {
        missing.add(`${name} (texture)`);
      }
    }
    if (txi?.length) files.set(`${name}.txi`, txi);
    else if (embedded) files.set(`${name}.txi`, new TextEncoder().encode(embedded));
    for (const info of [txi, embedded]) {
      if (!info?.length) continue;
      const metadata = new TXI(info);
      for (const ref of [metadata.bumpMapTexture, metadata.envMapTexture]) {
        const normalized = resourceName(ref);
        if (normalized) textures.add(normalized);
      }
    }
    await optional(name, "mat");
  }
  const assetCount = files.size;
  if (missing.size) files.set("missing-assets.txt", new TextEncoder().encode([...missing].join("\n") + "\n"));
  return {
    buffer: ZIPObject.buildStoreOnly([...files].map(([path, data]) => ({ path, data }))),
    assetCount,
    missing: [...missing],
  };
}
