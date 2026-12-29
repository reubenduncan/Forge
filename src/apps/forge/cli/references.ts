import { GFFDataType } from "@/enums/resource/GFFDataType";
import { GFFObject } from "@/resource/GFFObject";
import type { GFFStruct } from "@/resource/GFFStruct";
import { ResourceTypes as RT } from "@/resource/ResourceTypes";
import { resourceKey } from "@/apps/forge/module/moduleResource";
import { type ProjectSession, type ReadGameResource, readProjectModule } from "@/apps/forge/project/projectData";

export interface ReferenceIssue {
  severity: "error";
  code: string;
  message: string;
  module: string;
}

const placedTemplates = {
  "Creature List": RT.utc, "Door List": RT.utd, "Placeable List": RT.utp, TriggerList: RT.utt,
  "Encounter List": RT.ute, WaypointList: RT.utw, SoundList: RT.uts, StoreList: RT.utm, List: RT.uti,
};

const resref = (node: GFFStruct, name: string) => String(node.getFieldByLabel(name)?.getValue() ?? "").toLowerCase();
const children = (node: GFFStruct, name: string) => node.getFieldByLabel(name)?.getChildStructs() ?? [];

export async function validateReferences(project: ProjectSession, names: string[], readGame: ReadGameResource) {
  const issues: ReferenceIssue[] = [];
  const stock = new Map<string, Promise<Uint8Array | undefined>>();
  for (const module of names) {
    const { resources } = await readProjectModule(project, module, true, readGame);
    const local = new Map(resources.map(resource => [resourceKey(resource.resref, resource.type), resource.buffer]));
    const read = async (name: string, type: number) => {
      const key = resourceKey(name, type);
      const bytes = local.get(key) ?? project.globalAssets.get(key)?.buffer;
      if (bytes) return bytes;
      let original = stock.get(key);
      if (!original) {
        original = readGame(name, type);
        stock.set(key, original);
      }
      return original;
    };
    const missing = (code: string, message: string) => { issues.push({ severity: "error", code, message, module }); };
    const script = async (name: string, owner: string) => {
      if (!name || name === "****") return;
      if (!(await read(name, RT.ncs)) && !(await read(name, RT.nss))) missing("MISSING_SCRIPT", `${owner} refers to missing script ${name}.`);
    };
    const scriptFields = async (node: GFFStruct, matches: RegExp, owner: string) => {
      for (const field of node.getFields()) {
        if (!matches.test(field.getLabel()) || ![GFFDataType.RESREF, GFFDataType.CEXOSTRING].includes(field.getType())) continue;
        await script(String(field.getValue() ?? "").toLowerCase(), `${owner}.${field.getLabel()}`);
      }
    };
    const visitedDialogues = new Set<string>();
    const dialogue = async (name: string, owner: string) => {
      if (!name || name === "****" || visitedDialogues.has(name)) return;
      visitedDialogues.add(name);
      const buffer = await read(name, RT.dlg);
      if (!buffer) { missing("MISSING_DIALOGUE", `${owner} refers to missing dialogue ${name}.`); return; }
      const root = new GFFObject(buffer).RootNode;
      const entries = children(root, "EntryList");
      const replies = children(root, "ReplyList");
      const walk = async (links: GFFStruct[], limit: number) => {
        for (const link of links) {
          const index = link.getFieldByLabel("Index")?.getValue();
          if (!Number.isInteger(index) || index < 0 || index >= limit) missing("DIALOGUE_LINK", `${name}.dlg has an out-of-range link index.`);
          await scriptFields(link, /^Active2?$/, `${name}.dlg condition`);
        }
      };
      await scriptFields(root, /^(EndConversation|EndConverAbort)$/, `${name}.dlg`);
      await walk(children(root, "StartingList"), entries.length);
      for (const entry of entries) {
        await scriptFields(entry, /^Script2?$/, `${name}.dlg entry`);
        await walk(children(entry, "RepliesList"), replies.length);
      }
      for (const reply of replies) {
        await scriptFields(reply, /^Script2?$/, `${name}.dlg reply`);
        await walk(children(reply, "EntriesList"), entries.length);
      }
    };
    const ifo = new GFFObject(local.get(resourceKey("module", RT.ifo))).RootNode;
    const entry = resref(ifo, "Mod_Entry_Area");
    const are = new GFFObject(local.get(resourceKey(entry, RT.are))).RootNode;
    const git = new GFFObject(local.get(resourceKey(entry, RT.git))).RootNode;
    await scriptFields(ifo, /^Mod_On/, "module.ifo");
    await scriptFields(are, /^(OnEnter|OnExit|OnHeartbeat|OnUserDefined)$/, `${entry}.are`);
    const visitedTemplates = new Set<string>();
    for (const [label, type] of Object.entries(placedTemplates)) for (const object of children(git, label)) {
      const name = resref(object, "TemplateResRef") || resref(object, "ResRef");
      if (!name || name === "****") continue;
      const key = resourceKey(name, type as number);
      if (visitedTemplates.has(key)) continue;
      visitedTemplates.add(key);
      const bytes = await read(name, type as number);
      if (!bytes) { missing("MISSING_TEMPLATE", `${label} in ${entry}.git refers to missing template ${name}.`); continue; }
      const template = new GFFObject(bytes).RootNode;
      const ext = RT.getKeyByValue(type);
      await scriptFields(template, /^(Script|On)[A-Z]/, `${name}.${ext}`);
      await dialogue(resref(template, "Conversation"), `${name}.${ext}`);
    }
  }
  return issues;
}
