import * as KotOR from "@/KotOR";
import { ModuleData } from "@/apps/forge/module/moduleTypes";
import { ModuleLoader, ModuleContainer } from "@/apps/forge/module/ModuleLoader";
import { buildComponents, RawInstance, RawModuleLists } from "@/apps/forge/module/moduleParse";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";

/** GIT list label per component type (verified against ModuleArea/ForgeArea). */
const GIT_LIST_LABELS: Record<string, string> = {
  creature: "Creature List",
  door: "Door List",
  placeable: "Placeable List",
  trigger: "TriggerList",
  encounter: "Encounter List",
  waypoint: "WaypointList",
  sound: "SoundList",
  store: "StoreList",
  camera: "CameraList",
};

function strField(struct: any, label: string): string | undefined {
  try {
    if (struct?.hasField?.(label)) {
      const v = struct.getFieldByLabel(label)?.getValue();
      return v != null ? String(v) : undefined;
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

function readInstances(git: any, label: string, isCamera = false): RawInstance[] {
  const out: RawInstance[] = [];
  try {
    if (!git?.RootNode?.hasField?.(label)) return out;
    const field = git.getFieldByLabel(label);
    const structs = field?.childStructs ?? [];
    for (const s of structs) {
      if (isCamera) {
        const id = strField(s, "CameraID");
        out.push({ cameraId: id != null ? Number(id) : undefined });
      } else {
        out.push({
          resref: strField(s, "TemplateResRef"),
          tag: strField(s, "Tag"),
        });
      }
    }
  } catch (e) {
    console.warn("RealModuleLoader: failed reading list", label, e);
  }
  return out;
}

function readRooms(are: any): string[] {
  const out: string[] = [];
  try {
    if (!are?.RootNode?.hasField?.("Rooms")) return out;
    const structs = are.getFieldByLabel("Rooms")?.childStructs ?? [];
    for (const s of structs) {
      const name = strField(s, "RoomName");
      if (name) out.push(name);
    }
  } catch (e) {
    console.warn("RealModuleLoader: failed reading rooms", e);
  }
  return out;
}

/** Returns the first archive resource of a given resource type. */
function firstOfType(archive: any, resType: number): any {
  return (archive.resources || []).find((r: any) => r.resType === resType);
}

export class RealModuleLoader implements ModuleLoader {
  async load(
    modulePath: string,
    name: string,
    container: ModuleContainer
  ): Promise<ModuleData> {
    const buffer = await KotOR.GameFileSystem.readFile(modulePath);

    const archive: any =
      container === "rim"
        ? new (KotOR as any).RIMObject(buffer)
        : new (KotOR as any).ERFObject(buffer);
    await archive.load();

    const RT = (KotOR as any).ResourceTypes;

    const readGFF = async (resType: number) => {
      const res = firstOfType(archive, resType);
      if (!res) return undefined;
      const buf = await archive.getResourceBuffer(res);
      return { gff: new (KotOR as any).GFFObject(buf), resref: res.resRef as string };
    };

    const ifo = await readGFF(RT.ifo);
    const are = await readGFF(RT.are);
    const git = await readGFF(RT.git);

    const raw: RawModuleLists = {
      room: are ? readRooms(are.gff) : [],
      creature: git ? readInstances(git.gff, GIT_LIST_LABELS.creature) : [],
      door: git ? readInstances(git.gff, GIT_LIST_LABELS.door) : [],
      placeable: git ? readInstances(git.gff, GIT_LIST_LABELS.placeable) : [],
      trigger: git ? readInstances(git.gff, GIT_LIST_LABELS.trigger) : [],
      encounter: git ? readInstances(git.gff, GIT_LIST_LABELS.encounter) : [],
      waypoint: git ? readInstances(git.gff, GIT_LIST_LABELS.waypoint) : [],
      sound: git ? readInstances(git.gff, GIT_LIST_LABELS.sound) : [],
      store: git ? readInstances(git.gff, GIT_LIST_LABELS.store) : [],
      camera: git ? readInstances(git.gff, GIT_LIST_LABELS.camera, true) : [],
    };

    const data: ModuleData = {
      name,
      areaResref: are?.resref,
      ifoResref: ifo?.resref,
      areResref: are?.resref,
      gitResref: git?.resref,
      components: buildComponents(raw),
    };

    ModuleSession.set(
      new ModuleSession(data, {
        archive,
        ifo: ifo?.gff,
        are: are?.gff,
        git: git?.gff,
      })
    );

    return data;
  }
}
