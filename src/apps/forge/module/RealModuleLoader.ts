import { loadProjectModule } from "@/apps/forge/project/projectData";
import { createSceneSession } from "./newScene";
import { readSceneFolder } from "./sceneFolder";
import * as KotOR from "@/KotOR";
import { ModuleData } from "@/apps/forge/module/moduleTypes";
import { ModuleLoader, ModuleContainer } from "@/apps/forge/module/ModuleLoader";
import { buildComponents, RawInstance } from "@/apps/forge/module/moduleParse";
import { GIT_LIST_LABELS, ModuleSession } from "@/apps/forge/module/ModuleSession";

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
          resref: strField(s, "TemplateResRef") ?? strField(s, "ResRef"),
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
      out.push(name ?? "");
    }
  } catch (e) {
    console.warn("RealModuleLoader: failed reading rooms", e);
  }
  return out;
}

export function readModuleComponents(are: KotOR.GFFObject, git: KotOR.GFFObject) {
  return buildComponents({
    room: readRooms(are),
    ...Object.fromEntries(Object.entries(GIT_LIST_LABELS).map(([type, label]) =>
      [type, readInstances(git, label, type === "camera")])),
  });
}

export class RealModuleLoader implements ModuleLoader {
  async load(
    modulePath: string,
    name: string,
    container: ModuleContainer,
    signal?: AbortSignal,
    directoryHandle?: FileSystemDirectoryHandle
  ): Promise<ModuleData> {
    if (container === "new") {
      signal?.throwIfAborted();
      const session = createSceneSession();
      ModuleSession.set(session);
      return session.data;
    }
    const folder = container === "project" ? await loadProjectModule(name) : container === "folder" ? await readSceneFolder(modulePath, directoryHandle) : undefined;
    let archive = folder?.archive as KotOR.RIMObject | KotOR.ERFObject | undefined;
    if (!archive) {
      const buffer = await KotOR.GameFileSystem.readFile(modulePath);
      archive = container === "rim" ? new KotOR.RIMObject(buffer) : new KotOR.ERFObject(buffer);
      await archive.load();
    }
    if (folder) {
      const candidate = folder.name ?? name;
      name = typeof candidate === "string" && /^[a-z0-9_]{1,16}$/i.test(candidate) ? candidate : folder.area;
    }

    const RT = KotOR.ResourceTypes;
    const entries = archive instanceof KotOR.ERFObject ? archive.keyList : archive.resources;
    const readGFF = async (resType: number) => {
      const res = entries.find(entry => entry.resType === resType && (!folder ||
        entry.resRef === (resType === RT.ifo ? "module" : folder.area)));
      if (!res) return undefined;
      const buf = await archive.getResourceBufferByResRef(res.resRef, resType);
      return { gff: new KotOR.GFFObject(buf), resref: res.resRef };
    };

    const ifo = await readGFF(RT.ifo);
    const are = await readGFF(RT.are);
    const git = await readGFF(RT.git);

    const data: ModuleData = {
      name,
      displayName: name === "untitled" ? "Untitled Scene" : undefined,
      areaResref: are?.resref,
      ifoResref: ifo?.resref,
      areResref: are?.resref,
      gitResref: git?.resref,
      components: readModuleComponents(are?.gff, git?.gff),
    };

    signal?.throwIfAborted();
    ModuleSession.set(new ModuleSession(data, {
      archive,
      modulePath,
      projectModule: container === "project",
      projectDocument: folder && "projectDocument" in folder ? folder.projectDocument : undefined,
      projectResources: folder && "projectResources" in folder ? folder.projectResources : undefined,
      archives: folder?.archives,
      dialogueArchive: folder?.dialogueArchive,
      ifo: ifo?.gff,
      are: are?.gff,
      git: git?.gff,
    }));
    return data;
  }
}
