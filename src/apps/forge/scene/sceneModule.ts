import { CacheScope } from "@/enums/resource/CacheScope";
import * as KotOR from "@/KotOR";
import { TabModuleEditorState } from "@/apps/forge/states/tabs/TabModuleEditorState";
import { ForgeModule } from "@/apps/forge/module-editor/ForgeModule";
import { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { updateSceneLighting } from "./sceneEditing";
import { CameraFocusMode } from "@/apps/forge/UI3DRenderer";

/**
 * Builds the in-editor 3D scene for the currently open module by reusing the
 * live IFO/ARE/GIT GFFs held in `ModuleSession` (populated by RealModuleLoader).
 *
 * Mirrors the legacy `TabModuleEditorState.FromProject` flow but sources the
 * GFFs from the session instead of a Project. Only runs when real GFFs are
 * present (i.e. not preview / not yet loaded). Returns true if a module was built.
 */
/**
 * Reads the area LYT (room layout) and VIS (room visibility) and sets them on
 * the area before load. Tries the module's own archive first (so module
 * overrides win), then falls back to the global ResourceLoader (BIFs + loaded
 * archives) by area resref — the same source the engine's ModuleArea uses.
 */
async function injectAreaLayoutAndVis(
  area: any,
  archives: (KotOR.RIMObject | KotOR.ERFObject)[],
  areaResRef: string
): Promise<void> {
  const RT = (KotOR as any).ResourceTypes;

  const fromArchive = async (resType: number): Promise<Uint8Array | undefined> => {
    for (const archive of archives) {
      if (!archive?.hasResource(areaResRef, resType)) continue;
      const bytes = await archive.getResourceBufferByResRef(areaResRef, resType);
      if (bytes) return bytes;
    }
    return undefined;
  };

  const fromResourceLoader = async (resType: number): Promise<Uint8Array | undefined> => {
    if (!areaResRef) return undefined;
    try {
      const buf = await (KotOR as any).ResourceLoader.loadResource(resType, areaResRef);
      return buf && buf.length ? buf : undefined;
    } catch {
      return undefined;
    }
  };

  try {
    const lytBuf = (await fromArchive(RT.lyt)) || (await fromResourceLoader(RT.lyt));
    if (lytBuf) area.layout = new (KotOR as any).LYTObject(lytBuf);
    else console.warn(`injectAreaLayoutAndVis: no LYT found for "${areaResRef}"`);
  } catch (e) {
    console.warn("injectAreaLayoutAndVis: failed to read LYT", e);
  }

  try {
    const visBuf = (await fromArchive(RT.vis)) || (await fromResourceLoader(RT.vis));
    if (visBuf) {
      const vis = new (KotOR as any).VISObject(visBuf);
      vis.read();
      vis.attachArea(area);
      area.visObject = vis;
    } else {
      console.warn(`injectAreaLayoutAndVis: no VIS found for "${areaResRef}"`);
    }
  } catch (e) {
    console.warn("injectAreaLayoutAndVis: failed to read VIS", e);
  }
}

export async function buildSceneModule(
  controller: TabModuleEditorState
): Promise<boolean> {
  const session = ModuleSession.current;
  const payload = session?.payload;
  const ifo = payload?.ifo;
  const are = payload?.are;
  const git = payload?.git;

  if (!ifo || !are || !git) {
    // Preview / templates-only / not loaded — nothing to render.
    return false;
  }

  try {
    // Unload any previously-loaded module so scenes don't stack in the renderer.
    controller.ui3DRenderer.clearModuleObjects();
    controller.selectedGameObject = undefined;
    controller.ui3DRenderer.disablePreview();
    controller.module = undefined;

    const module = new ForgeModule(ifo as KotOR.GFFObject);
    module.transWP = "";
    module.setFromIFO(ifo as KotOR.GFFObject);

    module.area = new ForgeArea(git as KotOR.GFFObject, are as KotOR.GFFObject);
    module.area.module = module;
    module.areas = [module.area];

    // Register the full module archive set with the engine resource loader so
    // room models / walkmeshes / textures AND blueprints (UTC/UTP/UTD/…) resolve
    // through MDLLoader / ResourceLoader (which search ResourceLoader.ModuleArchives).
    //
    // For RIM modules the placed-object blueprints live in a sibling
    // "<name>_s.rim", which the game loads alongside the main RIM (see
    // Module.GetModuleArchives / GetModuleRimB). Without it, creatures/placeables/
    // doors can't load their templates and never render or populate the inspector.
    // .mod modules are self-contained, so the sibling simply won't exist.
    try {
      const archives: (KotOR.RIMObject | KotOR.ERFObject)[] = payload.archives ?? [payload.archive];
      if (!payload.archives && /\.(?:mod|rim)$/i.test(payload.modulePath)) {
        try {
          const path = payload.modulePath.replace(/\.(?:mod|rim)$/i, "_s.rim");
          const buffer = await KotOR.GameFileSystem.readFile(path);
          archives.push(await new KotOR.RIMObject(buffer).load());
        } catch (e) {
          console.warn("Could not load companion RIM", e);
        }
      }
      const dialoguePath = payload.modulePath?.replace(/\.(?:mod|rim)$/i, "_dlg.erf");
      if (!payload.archives && dialoguePath && dialoguePath !== payload.modulePath) {
        const buffer = await KotOR.GameFileSystem.readFile(dialoguePath).catch((): undefined => undefined);
        if (buffer?.length) {
          const dialogue = await new KotOR.ERFObject(buffer).load();
          payload.dialogueArchive = dialogue;
          archives.push(dialogue);
        }
      }
      module.archives = archives;
      // Initialize the cache, then replay duplicates in source precedence order.
      await KotOR.ResourceLoader.InitModuleCache(archives);
      for (const archive of archives.slice().reverse()) {
        const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
        for (const entry of entries) {
          if (archives.filter(candidate => candidate.hasResource(entry.resRef, entry.resType)).length <= 1) continue;
          const buffer = await archive.getResourceBufferByResRef(entry.resRef, entry.resType);
          KotOR.ResourceLoader.setCache(CacheScope.MODULE, entry.resType, entry.resRef, buffer);
        }
      }
    } catch (e) {
      console.warn("buildSceneModule: failed to register module archives", e);
    }

    // The area resref (e.g. "m01aa") used for LYT/VIS/GIT/ARE lookup comes
    // from the IFO's Mod_Area_list — NOT from the ARE's localized Name field.
    const areaResRef: string = (() => {
      try {
        const ifoGFF = ifo as KotOR.GFFObject;
        const areaList = ifoGFF.RootNode.getFieldByLabel("Mod_Area_list");
        const structs = areaList?.getChildStructs();
        if (structs && structs.length > 0) {
          return structs[0].getFieldByLabel("Area_Name")?.getValue() || "";
        }
      } catch {
        // fall through
      }
      // Last resort: use the entry area from Mod_Entry_Area
      try {
        const entryArea = (ifo as KotOR.GFFObject).RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue();
        if (entryArea) return entryArea;
      } catch {
        // fall through
      }
      return "";
    })();

    // Inject LYT (room layout/positions) and VIS (room visibility) from the
    // module's own archive. The legacy ForgeArea sourced these from the scrapped
    // ProjectFileSystem; in the Forge-first flow they live in the loaded ERF/RIM.
    if (payload.layout) module.area.layout = payload.layout;
    else await injectAreaLayoutAndVis(module.area, module.archives, session.data.areResref || areaResRef);

    // Link to the renderer and load the area geometry/objects into the scene.
    module.setContext(controller.ui3DRenderer);
    await module.load();

    // One-line diagnostic: did rooms get created, did any load into the scene,
    // and is the module archive registered with the resource loader?
    try {
      const roomCount = (module.area as any)?.rooms?.length ?? 0;
      const selectableCount = controller.ui3DRenderer.selectable.children.reduce(
        (n: number, g: any) => n + (g.children?.length || 0), 0);
      const archives = (KotOR as any).ResourceLoader.ModuleArchives?.length ?? 0;
      console.log(`[buildSceneModule] areaResRef="${areaResRef}" rooms=${roomCount} selectableChildren=${selectableCount} moduleArchives=${archives} hasLayout=${!!(module.area as any)?.layout}`);
    } catch (e) { /* diagnostic only */ }

    // Frame the loaded module objects, not the whole scene — otherwise the
    // 2500-unit editor grid (and any stray object) dominates the camera fit.
    controller.ui3DRenderer.setCameraFocusMode(CameraFocusMode.SELECTABLE);

    controller.module = module;
    updateSceneLighting(are);
    controller.processEventListener("onModuleLoaded", [module]);
    return true;
  } catch (e) {
    console.error("buildSceneModule: failed to build module scene", e);
    return false;
  }
}
