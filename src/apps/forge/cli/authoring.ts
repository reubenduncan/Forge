import { applyJsonPatch, type JsonPatch } from "./jsonPatch";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { GFFObject } from "@/resource/GFFObject";
import { GFFField } from "@/resource/GFFField";
import { GFFDataType } from "@/enums/resource/GFFDataType";
import { ERFObject } from "@/resource/ERFObject";
import { RIMObject } from "@/resource/RIMObject";
import { TwoDAObject } from "@/resource/TwoDAObject";
import { ResourceTypes as RT } from "@/resource/ResourceTypes";
import { fromProjectGff, isBinaryGff, toProjectGff } from "@/apps/forge/project/gffJson";
import {
  ProjectSession, type ReadGameResource, assetIdentity, defaultResourceDirectory, findResourceFile, projectResourceFilename,
  projectResourcePart, readAsset, readModuleDocument, resourceScope, writeProjectModule,
} from "@/apps/forge/project/projectData";
import { readSceneFolder, type ResourcePart } from "@/apps/forge/module/sceneFolder";
import { resourceKey, type ModuleResource } from "@/apps/forge/module/moduleResource";
import { importDialogueText, exportDialogueText } from "@/apps/forge/components/Dialogue/dialogueText";
import { importJournalYaml, exportJournalYaml } from "@/apps/forge/components/Journal/journalYaml";

export interface ResourceAddress { resref: string; type: string; module?: string }

export interface AuthoringArguments {
  module?: string;
  input?: string;
  container?: "mod" | "rim" | "folder";
  companion?: string;
  dialogueArchive?: string;
  resource?: ResourceAddress;
  destination?: string;
  replace?: boolean;
  replaceExisting?: boolean;
  format?: string;
  patch?: JsonPatch[];
  variables?: { name: string; type: string }[];
}

const decoder = new TextDecoder();
const encodeJson = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2) + "\n");

function resourceType(project: ProjectSession, address: ResourceAddress) {
  if (address.module && !project.moduleNames.has(address.module)) throw new Error(`Unknown module ${address.module}.`);
  return assetIdentity(`${address.resref}.${address.type}`).type;
}

function gffFrom(bytes: Uint8Array, format: string) {
  if (format === "json") return fromProjectGff(JSON.parse(decoder.decode(bytes)));
  if (!isBinaryGff(bytes)) throw new Error("Expected a native GFF resource.");
  return new GFFObject(bytes);
}

export async function readDialogue(project: ProjectSession, address: ResourceAddress, format: string) {
  if (address.type !== "dlg") throw new Error("Dialogue operations need a dlg resource.");
  const type = resourceType(project, address);
  const existing = findResourceFile(project, address.resref, type, address.module);
  if (!existing) throw new Error(`Dialogue ${address.resref} was not found.`);
  const { buffer } = await readAsset(project.target, existing.file);
  if (format === "dlg") return buffer;
  const gff = gffFrom(buffer, "dlg");
  return format === "json" ? encodeJson(toProjectGff(gff)) : new TextEncoder().encode(exportDialogueText(gff.RootNode));
}

async function packageAsset(project: ProjectSession, args: AuthoringArguments, address: ResourceAddress, bytes: Uint8Array) {
  const type = resourceType(project, address);
  if ([RT.ifo, RT.are, RT.git].includes(type)) throw new Error("Import IFO, ARE and GIT together with module.import.");
  const existing = [...project.resourceFiles.values()].find(entry =>
    entry.resref === address.resref && entry.type === type && entry.module === address.module);
  if (existing && !args.replace) throw new Error(`Resource already exists at ${existing.file}.`);
  if (existing && args.destination && args.destination !== existing.file) {
    throw new Error("Replace the existing resource in place.");
  }

  const native = { resref: address.resref, type, buffer: bytes, part: projectResourcePart(type) };
  const name = projectResourceFilename(native);
  const file = args.destination ?? existing?.file ?? `${defaultResourceDirectory(project, type, address.module)}/${name}`;
  const identity = assetIdentity(basename(file));
  if (identity.type !== type || identity.resref !== address.resref || resourceScope(project, file) !== address.module) {
    throw new Error("Destination does not match the resource identity and scope.");
  }
  if (identity.json) bytes = encodeJson(toProjectGff(gffFrom(bytes, "native")));
  return new Map([[file, bytes]]);
}

export async function importAsset(project: ProjectSession, operation: string, args: AuthoringArguments) {
  const bytes = await readFile(resolve(args.input));
  if (operation === "journal.merge") {
    const address = { resref: "global", type: "jrl" };
    const existing = findResourceFile(project, address.resref, RT.jrl);
    const blank = new GFFObject();
    blank.FileType = "JRL ";
    blank.addField(new GFFField(GFFDataType.LIST, "Categories"));
    const current = existing ? gffFrom((await readAsset(project.target, existing.file)).buffer, "jrl") : blank;
    const input = args.format === "yaml" ? decoder.decode(bytes) : exportJournalYaml(gffFrom(bytes, args.format));
    const merged = importJournalYaml(current, input);
    if (args.replaceExisting === false && merged.entriesUpdated) throw new Error("The journal import would overwrite an existing state.");
    return packageAsset(project, { replace: true }, address, merged.gff.getExportBuffer());
  }
  const address = args.resource;
  let native: Uint8Array = bytes;
  if (operation === "dialogue.import") {
    if (address.type !== "dlg") throw new Error("Dialogue operations need a dlg resource.");
    const gff = args.format === "ink" ? importDialogueText(decoder.decode(bytes)) : gffFrom(bytes, args.format);
    if (gff.FileType !== "DLG ") throw new Error("Invalid dialogue file type.");
    native = gff.getExportBuffer();
  } else if (operation === "table.import") {
    if (address.type !== "2da") throw new Error("Table import needs a 2da resource.");
    native = args.format === "csv" ? TwoDAObject.fromCSV(decoder.decode(bytes)).toExportBuffer() : bytes;
    if (decoder.decode(native.subarray(0, 8)) !== "2DA V2.b") throw new Error("Expected a 2DA V2.b table.");
  } else if (args.input.toLowerCase().endsWith(".json")) {
    native = gffFrom(bytes, "json").getExportBuffer();
  }
  return packageAsset(project, args, address, native);
}

export async function importModule(project: ProjectSession, args: AuthoringArguments, readGame: ReadGameResource) {
  const input = resolve(args.input);
  const name = args.module;
  if (project.moduleNames.has(name)) throw new Error(`Module ${name} already exists.`);

  let archives: (RIMObject | ERFObject)[];
  let dialogue: ERFObject | undefined;
  if (args.container === "folder") {
    if (args.companion || args.dialogueArchive) throw new Error("Use standalone archive options with MOD or RIM input.");
    ({ archives, dialogueArchive: dialogue } = await readSceneFolder(input));
  } else {
    const load = async (filename: string, rim: boolean) => {
      const bytes = await readFile(resolve(filename));
      const header = decoder.decode(bytes.subarray(0, 8));
      if (rim ? header !== "RIM V1.0" : !["MOD V1.0", "ERF V1.0"].includes(header)) throw new Error(`Invalid archive header in ${filename}.`);
      return rim ? new RIMObject(bytes).load() : new ERFObject(bytes).load();
    };
    archives = [await load(input, args.container === "rim")];
    const stem = input.replace(/\.(?:rim|mod)$/i, "");
    if (args.companion || args.container === "rim") archives.push(await load(args.companion ?? `${stem}_s.rim`, true));
    if (args.dialogueArchive || (args.container === "rim" && existsSync(`${stem}_dlg.erf`))) {
      dialogue = await load(args.dialogueArchive ?? `${stem}_dlg.erf`, false) as ERFObject;
      archives.push(dialogue);
    }
  }

  const resources = new Map<string, ModuleResource>();
  for (const [index, archive] of archives.entries()) {
    const entries = archive instanceof RIMObject ? archive.resources : archive.keyList;
    for (const { resRef, resType } of entries) {
      const resref = resRef.toLowerCase();
      const key = resourceKey(resref, resType);
      if (resources.has(key)) continue;
      const part: ResourcePart = archive === dialogue ? "dialogue" : index === 0 ? projectResourcePart(resType) : "companion";
      resources.set(key, { resref, type: resType, part, buffer: await archive.getResourceBufferByResRef(resRef, resType) });
    }
  }
  const ifo = resources.get(resourceKey("module", RT.ifo));
  const entry = ifo && gffFrom(ifo.buffer, "native").RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue()?.toLowerCase();
  if (entry && !resources.has(resourceKey(entry, RT.lyt))) {
    const area = resources.get(resourceKey(entry, RT.are));
    if (area && gffFrom(area.buffer, "native").RootNode.getFieldByLabel("Rooms")?.getChildStructs().length) {
      const layout = await readGame(entry, RT.lyt);
      if (!layout?.length) throw new Error(`Missing ${entry}.lyt. Provide the matching game directory or include the layout in the import.`);
      resources.set(resourceKey(entry, RT.lyt), { resref: entry, type: RT.lyt, part: "companion", buffer: layout });
    }
  }

  const stage = await mkdtemp(join(tmpdir(), "forge-module-import-"));
  try {
    const staged = new ProjectSession({ type: "electron", path: stage }, project.settings);
    await writeProjectModule(staged, name, [...resources.values()], args.container === "rim" ? "rim" : "mod");
    const files = new Map<string, Uint8Array>();
    const scan = async (directory = "") => {
      for (const entry of await readdir(join(stage, directory), { withFileTypes: true })) {
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await scan(path);
        else files.set(path, await readFile(join(stage, path)));
      }
    };
    await scan();
    for (const path of files.keys()) {
      if (project.target.type === "electron" && existsSync(join(project.target.path, path))) {
        throw new Error(`Import would overwrite ${path}.`);
      }
    }
    return files;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function patchDocument(project: ProjectSession, operation: string, args: AuthoringArguments) {
  if (operation === "module.patch") {
    const original = await readModuleDocument(project, args.module);
    const next = applyJsonPatch(original, args.patch);
    if (next.version !== 1 || next.name !== original.name || !["mod", "rim"].includes(next.format)) {
      throw new Error("The patch changed the module identity or format.");
    }
    const ifo = fromProjectGff(next.ifo.gff);
    const are = fromProjectGff(next.are.gff);
    const git = fromProjectGff(next.git.gff);
    const entry = ifo.RootNode.getFieldByLabel("Mod_Entry_Area")?.getValue();
    if (next.ifo.resref !== "module" || ifo.FileType !== "IFO " || are.FileType !== "ARE " || git.FileType !== "GIT " ||
        next.are.resref !== entry || next.git.resref !== entry) {
      throw new Error("The patched IFO, ARE and GIT disagree about the entry area.");
    }
    return new Map([[`modules/${next.name}.json`, encodeJson(next)]]);
  }
  const address = args.resource;
  const type = resourceType(project, address);
  const resource = [...project.resourceFiles.values()].find(candidate => candidate.resref === address.resref &&
    candidate.type === type && candidate.module === address.module);
  if (!resource) throw new Error("The resource is not present in the requested scope.");
  const { buffer } = await readAsset(project.target, resource.file);
  const original = gffFrom(buffer, "native");
  const next = fromProjectGff(applyJsonPatch(toProjectGff(original), args.patch));
  if (next.FileType !== original.FileType) throw new Error("Cannot change the resource's GFF file type.");
  return packageAsset(project, { replace: true }, address, next.getExportBuffer());
}

export async function declareGlobals(project: ProjectSession, args: AuthoringArguments, readGame: ReadGameResource) {
  const address = { resref: "globalcat", type: "2da" };
  const existing = findResourceFile(project, address.resref, RT["2da"]);
  const base = existing ? (await readAsset(project.target, existing.file)).buffer : await readGame(address.resref, RT["2da"]);
  if (!base?.length || decoder.decode(base.subarray(0, 8)) !== "2DA V2.b") throw new Error("Provide a project or stock globalcat.2da.");
  const table = new TwoDAObject(base);
  if (!table.columns.includes("name") || !table.columns.includes("type")) throw new Error("globalcat.2da needs name and type columns.");
  const rows = Object.values(table.rows) as { name: string; type: string; __rowlabel: string }[];
  const names = new Map(rows.map(row => [row.name.toLowerCase(), row.type.toLowerCase()]));
  const labels = new Set(rows.map(row => String(row.__rowlabel)));
  let index = rows.length;
  for (const { name, type } of args.variables) {
    if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`Invalid global name ${name}.`);
    const key = name.toLowerCase();
    if (names.has(key)) {
      if (names.get(key) !== type) throw new Error(`Global ${name} already has a different type.`);
      continue;
    }
    let label = index;
    while (labels.has(String(label))) label++;
    table.rows[index++] = { __rowlabel: String(label), name, type: type[0].toUpperCase() + type.slice(1) };
    names.set(key, type);
    labels.add(String(label));
  }
  const bytes = table.toExportBuffer();
  if (!bytes.length) throw new Error("Could not serialize globalcat.2da.");
  return packageAsset(project, { replace: true }, address, bytes);
}

export function convertGameResource(bytes: Uint8Array, format: string) {
  if (format === "json") return encodeJson(toProjectGff(gffFrom(bytes, "native")));
  if (format === "csv") return new TextEncoder().encode(new TwoDAObject(bytes).toCSV());
  if (format === "yaml") return new TextEncoder().encode(exportJournalYaml(gffFrom(bytes, "native")));
  return bytes;
}
