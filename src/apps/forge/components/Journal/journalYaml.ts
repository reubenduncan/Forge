import { parse, stringify } from "yaml";
import { GFFDataType as DT } from "@/enums/resource/GFFDataType";
import { GFFObject } from "@/resource/GFFObject";
import { GFFStruct } from "@/resource/GFFStruct";
import { GFFField } from "@/resource/GFFField";
import { CExoLocString } from "@/resource/CExoLocString";
import { CExoLocSubString } from "@/resource/CExoLocSubString";

export function list(struct: GFFStruct, label: string) {
  return struct.getFieldByLabel(label)?.getChildStructs() ?? [];
}

export function nextStructType(siblings: GFFStruct[]) {
  return siblings.length;
}

export function normalizeJournalStructTypes(root: GFFStruct) {
  list(root, "Categories").forEach((quest, index) => {
    quest.setType(index);
    list(quest, "EntryList").forEach((entry, index) => entry.setType(index));
  });
}

export function addToList(struct: GFFStruct, label: string, child: GFFStruct) {
  const field = struct.getFieldByLabel(label) ?? struct.addField(new GFFField(DT.LIST, label));
  field.addChildStruct(child);
}

const questFields = [
  ["name", "Name", DT.CEXOLOCSTRING],
  ["comment", "Comment", DT.CEXOSTRING],
  ["planetId", "PlanetID", DT.INT],
  ["plotIndex", "PlotIndex", DT.INT],
  ["priority", "Priority", DT.DWORD],
] as const;

const entryFields = [
  ["text", "Text", DT.CEXOLOCSTRING],
  ["end", "End", DT.WORD],
  ["xpPercentage", "XP_Percentage", DT.FLOAT],
] as const;

type FieldSpec = readonly [string, string, DT];
type Mapping = Record<string, unknown>;

function exportFields(struct: GFFStruct, specs: readonly FieldSpec[]) {
  const result: Mapping = {};
  for (const [key, label, type] of specs) {
    const field = struct.getFieldByLabel(label);
    if (!field) continue;
    if (type === DT.CEXOLOCSTRING) {
      const loc = field.getCExoLocString();
      result[key] = {
        strref: loc.getRESREF(),
        strings: loc.getStrings().map(item => ({ id: item.GetStringID(), text: item.str })),
      };
    } else {
      result[key] = field.getValue();
    }
  }
  return result;
}

export function exportJournalYaml(gff: GFFObject) {
  return stringify({
    quests: list(gff.RootNode, "Categories").map(quest => ({
      tag: String(quest.getFieldByLabel("Tag")?.getValue() ?? ""),
      ...exportFields(quest, questFields),
      entries: list(quest, "EntryList").map(entry => ({
        id: entry.getFieldByLabel("ID")?.getValue(),
        ...exportFields(entry, entryFields),
      })),
    })),
  }, { lineWidth: 0 });
}

function mapping(value: unknown, allowed: string[], path: string): Mapping {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be a mapping.`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${path} has an unknown field "${key}".`);
  }
  return value as Mapping;
}

function sequence(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be a list.`);
  return value;
}

function text(value: unknown, path: string) {
  if (typeof value !== "string") throw new Error(`${path} must be a string.`);
  return value;
}

function integer(value: unknown, min: number, max: number, path: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${path} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

const MAX_DWORD = 4294967295;

function localized(value: unknown, path: string) {
  const loc = new CExoLocString();
  if (typeof value === "string") {
    loc.addSubString(value);
    return loc;
  }
  const data = mapping(value, ["strref", "strings"], path);
  if (data.strref !== undefined) {
    loc.setRESREF(integer(data.strref, -1, 2147483647, `${path}.strref`));
  }
  const ids = new Set<number>();
  for (const item of sequence(data.strings ?? [], `${path}.strings`)) {
    const translation = mapping(item, ["id", "text"], `${path}.strings item`);
    const id = integer(translation.id, 0, MAX_DWORD, `${path}.strings id`);
    if (ids.has(id)) throw new Error(`${path} repeats translation ID ${id}.`);
    ids.add(id);
    loc.addSubString(new CExoLocSubString(id, text(translation.text, `${path}.strings text`)));
  }
  return loc;
}

function writeFields(struct: GFFStruct, data: Mapping, specs: readonly FieldSpec[], path: string) {
  for (const [key, label, type] of specs) {
    const value = data[key];
    const at = `${path}.${key}`;
    let parsed: string | number | CExoLocString = 0;
    if (value === undefined && struct.hasField(label)) continue;
    if (type === DT.CEXOLOCSTRING) {
      parsed = value === undefined ? new CExoLocString() : localized(value, at);
    } else if (type === DT.CEXOSTRING) {
      parsed = text(value ?? "", at);
    } else if (type === DT.FLOAT) {
      if (value !== undefined && (typeof value !== "number" || !Number.isFinite(Math.fround(value)))) {
        throw new Error(`${at} must be a finite number.`);
      }
      parsed = typeof value === "number" ? value : 0;
    } else if (type === DT.WORD && typeof value === "boolean") {
      parsed = Number(value);
    } else if (type === DT.WORD) {
      parsed = integer(value ?? 0, 0, 65535, at);
    } else if (type === DT.INT) {
      parsed = integer(value ?? -1, -2147483648, 2147483647, at);
    } else {
      parsed = integer(value ?? 0, 0, MAX_DWORD, at);
    }
    const field = struct.getFieldByLabel(label) ?? struct.addField(new GFFField(type, label));
    field.setValue(parsed);
  }
}

function getOrAdd(
  parent: GFFStruct, label: string, match: (item: GFFStruct) => boolean, identity: string,
) {
  const siblings = list(parent, label);
  const matches = siblings.filter(match);
  if (matches.length > 1) throw new Error(`The journal contains more than one ${identity}.`);
  if (matches.length) return { item: matches[0], added: false };
  const item = new GFFStruct(nextStructType(siblings));
  addToList(parent, label, item);
  return { item, added: true };
}

export function importJournalYaml(gff: GFFObject, input: string) {
  const yaml: unknown = parse(input, { maxAliasCount: 0, uniqueKeys: true });
  const data = mapping(yaml, ["quests"], "Journal");
  const result = new GFFObject(gff.getExportBuffer());
  const counts = { questsAdded: 0, entriesAdded: 0, entriesUpdated: 0 };
  const tags = new Set<string>();

  for (const value of sequence(data.quests, "quests")) {
    const patch = mapping(value, ["tag", "entries", ...questFields.map(([key]) => key)], "Quest");
    const tag = text(patch.tag, "Quest tag").trim();
    if (!tag) throw new Error("Quest tags cannot be empty.");
    const normalized = tag.toLowerCase();
    if (tags.has(normalized)) throw new Error(`YAML repeats quest tag "${tag}".`);
    tags.add(normalized);
    const path = `Quest "${tag}"`;
    const { item: quest, added } = getOrAdd(result.RootNode, "Categories", existing =>
      String(existing.getFieldByLabel("Tag")?.getValue() ?? "").toLowerCase() === normalized, path);
    if (added) {
      counts.questsAdded++;
      quest.addField(new GFFField(DT.CEXOSTRING, "Tag", tag));
      quest.addField(new GFFField(DT.LIST, "EntryList"));
    }
    writeFields(quest, patch, questFields, path);

    const ids = new Set<number>();
    for (const value of sequence(patch.entries ?? [], `${path}.entries`)) {
      const patch = mapping(value, ["id", ...entryFields.map(([key]) => key)], `${path} entry`);
      const id = integer(patch.id, 0, MAX_DWORD, `${path} entry ID`);
      if (ids.has(id)) throw new Error(`${path} repeats entry ID ${id}.`);
      ids.add(id);
      const identity = `${path} entry ${id}`;
      const { item: entry, added } = getOrAdd(quest, "EntryList", existing =>
        existing.getFieldByLabel("ID")?.getValue() === id, identity);
      if (added) {
        counts.entriesAdded++;
        entry.addField(new GFFField(DT.DWORD, "ID", id));
      } else {
        counts.entriesUpdated++;
      }
      writeFields(entry, patch, entryFields, identity);
    }
  }
  normalizeJournalStructTypes(result.RootNode);
  return { gff: result, ...counts };
}
