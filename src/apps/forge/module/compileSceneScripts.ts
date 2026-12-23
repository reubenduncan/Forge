import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { compileNssSource } from "@/apps/forge/helpers/ForgeNWScriptCompile";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { ModuleSession, type ImportedResource } from "./ModuleSession";
import { listModuleAssets, readModuleAsset } from "./moduleAssets";
import { resourceKey } from "./moduleExport";

export async function compileSceneScripts() {
  const session = ModuleSession.current;
  if (!session || useForgeStore.getState().playMode) throw new Error("Open a scene and exit play mode before compiling scripts.");
  const { nss, ncs } = KotOR.ResourceTypes;
  const assets = listModuleAssets(session);
  const scripts = assets.filter(asset => asset.type === nss);
  const sources = new Set(scripts.map(asset => asset.resref));
  const decoder = new TextDecoder();
  const readInclude = async (resref: string) => {
    if (resref === "nwscript") return ""; // Already loaded as compiler definitions.
    if (ModuleSession.current !== session) throw new Error("The active scene changed.");
    if (sources.has(resref)) return decoder.decode(await readModuleAsset(resref, nss));
    try {
      return decoder.decode(await KotOR.ResourceLoader.loadResource(nss, resref));
    } catch {
      throw new Error(`Could not resolve include "${resref}.nss" in this scene or the game files.`);
    }
  };

  const compiled = new Map<string, ImportedResource>();
  const failed: { name: string; messages: string[] }[] = [];
  const skipped: string[] = [];
  for (const { resref, name } of scripts) {
    if (ModuleSession.current !== session || useForgeStore.getState().playMode) {
      throw new Error("The active scene changed during compilation.");
    }
    if (resref === "nwscript") {
      skipped.push(name);
      continue;
    }
    try {
      const raw = await readModuleAsset(resref, nss);
      const result = await compileNssSource(decoder.decode(raw), new Map(), { readInclude, skipIncludeOnly: true });
      if (result.skipped) {
        skipped.push(name);
      } else if (result.ok && result.ncs?.length) {
        const key = resourceKey(resref, ncs);
        const previous = session.importedResources.get(key);
        compiled.set(key, { resref, type: ncs, buffer: result.ncs, part: previous?.part ?? "companion" });
      } else {
        failed.push({ name, messages: result.errors.length ? result.errors.map(error => {
          const line = error.offender?.source?.first_line ?? error.statement?.source?.first_line;
          const message = error.message ?? String(error);
          return line ? `Line ${line} — ${message}` : message;
        }) : ["Compilation produced no bytecode."] });
      }
    } catch (error) {
      failed.push({ name, messages: [error instanceof Error ? error.message : String(error)] });
    }
  }

  if (ModuleSession.current !== session || useForgeStore.getState().playMode) {
    throw new Error("The active scene changed during compilation.");
  }
  if (compiled.size) {
    const cache = KotOR.ResourceLoader.CacheScopes[CacheScope.MODULE].get(ncs);
    const previous = [...compiled].map(([key, { resref }]) => ({
      key, resref, asset: session.importedResources.get(key),
      cached: cache?.get(resref), retired: session.retiredResources.has(key),
    }));
    const refresh = () => useForgeStore.getState().setModuleData({ ...session.data });
    const apply = () => {
      for (const [key, asset] of compiled) {
        session.importedResources.set(key, asset);
        session.retiredResources.delete(key);
        cache?.set(asset.resref, asset.buffer);
      }
      refresh();
    };
    apply();
    session.history.record({
      label: "Compile Scene Scripts",
      undo: () => {
        for (const { key, resref, asset, cached, retired } of previous) {
          if (asset) session.importedResources.set(key, asset);
          else session.importedResources.delete(key);
          if (cached) cache?.set(resref, cached);
          else cache?.delete(resref);
          if (retired) session.retiredResources.add(key);
        }
        const selection = useForgeStore.getState().selection;
        if ([...compiled.values()].some(asset => selection?.id === `module-asset:${asset.resref}.ncs`)) {
          useForgeStore.getState().clearSelection();
        }
        refresh();
      },
      redo: apply,
    });
  }

  return {
    compiled: [...compiled.values()].map(asset => `${asset.resref}.ncs`),
    failed,
    skipped,
  };
}
