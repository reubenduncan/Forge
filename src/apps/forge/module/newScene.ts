import * as KotOR from "@/apps/forge/KotOR";
import { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import { ForgeModule } from "@/apps/forge/module-editor/ForgeModule";
import { ModuleSession } from "./ModuleSession";

export const UNTITLED_SCENE = "Untitled Scene";

export function createSceneSession() {
  const areaRef = "untitled";
  const area = new ForgeArea();
  area.name.addSubString(UNTITLED_SCENE);
  area.tag = areaRef;
  area.sunAmbientColor = 0x7f7f7f;
  area.sunDiffuseColor = 0xffffff;
  area.moonAmbientColor = area.sunAmbientColor;
  area.moonDiffuseColor = area.sunDiffuseColor;
  const module = new ForgeModule();
  module.areas = [area];
  module.entryArea = areaRef;
  module.tag = areaRef;
  module.voId = "";
  module.name.addSubString(UNTITLED_SCENE);
  crypto.getRandomValues(module.id);

  const ifo = module.exportToIFO();
  const pth = new KotOR.GFFObject();
  pth.FileType = "PTH ";
  for (const label of ["Path_Points", "Path_Conections"]) {
    pth.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, label));
  }
  return new ModuleSession({
    name: areaRef,
    displayName: UNTITLED_SCENE,
    areaResref: areaRef,
    ifoResref: "module",
    areResref: areaRef,
    gitResref: areaRef,
    components: [],
  }, {
    ifo,
    are: area.exportToARE(),
    git: area.exportToGIT(),
    layout: new KotOR.LYTObject(),
    pth,
    archives: [],
  });
}
