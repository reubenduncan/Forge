import * as KotOR from "@/KotOR";
import { TabModuleEditorState } from "@/apps/forge/states/tabs/TabModuleEditorState";
import { ForgeModule } from "@/apps/forge/module-editor/ForgeModule";
import { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";

/**
 * Builds the in-editor 3D scene for the currently open module by reusing the
 * live IFO/ARE/GIT GFFs held in `ModuleSession` (populated by RealModuleLoader).
 *
 * Mirrors the legacy `TabModuleEditorState.FromProject` flow but sources the
 * GFFs from the session instead of a Project. Only runs when real GFFs are
 * present (i.e. not preview / not yet loaded). Returns true if a module was built.
 */
/** Reads LYT/VIS from the module archive and sets them on the area pre-load. */
async function injectAreaLayoutAndVis(area: any, archive: any): Promise<void> {
  if (!archive) return;
  const RT = (KotOR as any).ResourceTypes;
  const firstOfType = (resType: number) =>
    (archive.resources || []).find((r: any) => r.resType === resType);

  try {
    const lytRes = firstOfType(RT.lyt);
    if (lytRes) {
      const buf = await archive.getResourceBuffer(lytRes);
      area.layout = new (KotOR as any).LYTObject(buf);
    }
  } catch (e) {
    console.warn("injectAreaLayoutAndVis: failed to read LYT", e);
  }

  try {
    const visRes = firstOfType(RT.vis);
    if (visRes) {
      const buf = await archive.getResourceBuffer(visRes);
      const vis = new (KotOR as any).VISObject(buf);
      vis.read();
      vis.attachArea(area);
      area.visObject = vis;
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
    const module = new ForgeModule(ifo as KotOR.GFFObject);
    module.transWP = "";
    module.setFromIFO(ifo as KotOR.GFFObject);

    module.area = new ForgeArea(git as KotOR.GFFObject, are as KotOR.GFFObject);
    module.area.module = module;
    module.areas = [module.area];

    // Inject LYT (room layout/positions) and VIS (room visibility) from the
    // module's own archive. The legacy ForgeArea sourced these from the scrapped
    // ProjectFileSystem; in the Forge-first flow they live in the loaded ERF/RIM.
    await injectAreaLayoutAndVis(module.area, payload?.archive);

    // Link to the renderer and load the area geometry/objects into the scene.
    module.setContext(controller.ui3DRenderer);
    await module.load();

    controller.module = module;
    controller.processEventListener("onModuleLoaded", [module]);
    return true;
  } catch (e) {
    console.error("buildSceneModule: failed to build module scene", e);
    return false;
  }
}
