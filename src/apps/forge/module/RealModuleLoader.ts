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
          resref: strField(s, "TemplateResRef")?.trim() || strField(s, "ResRef"),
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
    directoryHandle?: FileSystemDirectoryHandle,
    readArchive = (file: string) => KotOR.GameFileSystem.readFile(file)
  ): Promise<ModuleData> {
    if (container === "new") {
      signal?.throwIfAborted();
      const session = createSceneSession();
      ModuleSession.set(session);
      return session.data;
    }
    const folder = container === "project" ? await loadProjectModule(name) : container === "folder" ? await readSceneFolder(modulePath, directoryHandle) : undefined;
    let archive = folder?.archive as KotOR.RIMObject | KotOR.ERFObject | undefined;
    const memoryScene = container === "mod" || container === "rim";
    let archives: (KotOR.RIMObject | KotOR.ERFObject)[] = folder?.archives;
    let dialogueArchive = folder?.dialogueArchive;
    if (!archive) {
      const sibling = (suffix: string) => readArchive(modulePath.replace(/\.(?:mod|rim)$/i, suffix))
        .catch((): undefined => undefined);
      const [main, companion, dialogue] = await Promise.all([
        readArchive(modulePath), sibling("_s.rim"), sibling("_dlg.erf"),
      ]);
      signal?.throwIfAborted();
      archive = await (container === "rim" ? new KotOR.RIMObject(main) : new KotOR.ERFObject(main)).load();
      archives = [archive];
      if (companion?.length) archives.push(await new KotOR.RIMObject(companion).load());
      if (dialogue?.length) {
        dialogueArchive = await new KotOR.ERFObject(dialogue).load();
        archives.push(dialogueArchive);
      }
    }
    if (folder) {
      const candidate = folder.name ?? name;
      name = typeof candidate === "string" && /^[a-z0-9_]{1,16}$/i.test(candidate) ? candidate : folder.area;
    }

    const RT = KotOR.ResourceTypes;
    const readGFF = async (resType: number, expected?: string) => {
      for (const source of archives ?? [archive]) {
        const entries = source instanceof KotOR.ERFObject ? source.keyList : source.resources;
        const res = entries.find(entry => entry.resType === resType &&
          (!expected || entry.resRef.toLowerCase() === expected));
        if (!res) continue;
        const buf = await source.getResourceBufferByResRef(res.resRef, resType);
        return { gff: new KotOR.GFFObject(buf), resref: res.resRef.toLowerCase() };
      }
    };

    const ifo = await readGFF(RT.ifo, "module") ?? await readGFF(RT.ifo);
    const areaName = folder?.area ?? strField(ifo?.gff.RootNode, "Mod_Entry_Area")?.toLowerCase();
    const [are, git] = await Promise.all([readGFF(RT.are, areaName), readGFF(RT.git, areaName)]);
    if (memoryScene && (!ifo || !are || !git)) throw new Error("The archive is missing the module IFO, ARE, or GIT.");

    let pth = are && (await readGFF(RT.pth, are.resref))?.gff;
    if (!pth && are) {
      const key = KotOR.KEYManager.Key?.getFileKey(are.resref, RT.pth);
      const bytes = key && await KotOR.KEYManager.Key.getFileBuffer(key);
      if (bytes?.length) pth = new KotOR.GFFObject(bytes);
    }

    const data: ModuleData = {
      name,
      memoryScene,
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
      format: container === "rim" ? "rim" : "mod",
      projectDocument: folder && "projectDocument" in folder ? folder.projectDocument : undefined,
      projectResources: folder && "projectResources" in folder ? folder.projectResources : undefined,
      archives,
      dialogueArchive,
      ifo: ifo?.gff,
      are: are?.gff,
      git: git?.gff,
      pth,
    }));
    return data;
  }
}
