import Ajv2020 from "ajv/dist/2020";
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { stdin, stdout, stderr } from "node:process";

import { ResourceTypes as RT } from "@/resource/ResourceTypes";
import { NWScriptParser } from "@/nwscript/compiler/NWScriptParser";
import { compileNss } from "@/apps/forge/helpers/compileNss";
import { resourceKey } from "@/apps/forge/module/moduleResource";
import {
  PROJECT_FILE, ProjectSession, type ProjectSettings, type BuildFormat, listProjectModules, loadGlobalAssets,
  ignoredResourcePath, readModuleDocument, readProjectModule, refreshResourceIndex,
} from "@/apps/forge/project/projectData";
import { compileResources, planProjectBuild, type BuildContext } from "@/apps/forge/project/projectBuild";
import { artifact, isMissing, publish, revision, withProjectLock } from "./projectFiles";
import { openGameResources } from "./gameResources";
import { importAsset, importModule, readDialogue, patchDocument, declareGlobals, convertGameResource, type AuthoringArguments } from "./authoring";
import { validateReferences, type ReferenceIssue } from "./references";
import { inspectArchives } from "./archiveInspection";

const schema: { $schema: string; $defs: { request: { oneOf: { properties: { operation: { enum: string[] } } }[] } } } =
  require("../../../../specs/forge-api.v1.schema.json");

const authoringOperations = [
  "module.import", "module.patch", "resource.import", "resource.patch", "dialogue.import", "journal.merge", "table.import", "globals.declare",
] as const;

const operations = [
  "capabilities", "project.init", "project.inspect", "module.list", "module.inspect",
  "project.validate", "project.build", "script.compile", "build.inspect",
  ...authoringOperations, "dialogue.export", "game.index", "game.extract", "story.plan", "project.apply",
] as const;

const validator = new Ajv2020();
const validate = validator.compile(schema);
const validateStory = validator.compile({ $schema: schema.$schema, $defs: schema.$defs, $ref: "#/$defs/storyManifest" });
const outputPath = /^build\/(?:modules\/[a-z0-9_]+\.(?:mod|rim)|override\/[a-z0-9_]+\.[a-z0-9]+|dialogf?\.tlk)$/i;

type Operation = typeof operations[number];
type AuthoringOperation = typeof authoringOperations[number];
type Step = { operation: AuthoringOperation; arguments: AuthoringArguments; bind?: string };
type Plan = { baseRevision: string; steps: Step[] };
type Arguments = AuthoringArguments & {
  plan?: Plan;
  name?: string; game?: "kotor" | "tsl";
  type?: string; query?: string; cursor?: string; limit?: number;
  output?: string; scripts?: string[]; level?: "structure" | "references" | "release";
};
type Request = {
  version: 1; operation: Operation; project?: string; gameDir?: string;
  arguments: Arguments; expectRevision?: string; dryRun?: boolean;
};
type Code = keyof typeof exitCodes;
type Diagnostic = { severity: "error"; code: string; message: string; module?: string };
type Response =
  | { version: 1; operation: Operation; ok: true; diagnostics: Diagnostic[]; result: unknown; revision?: string }
  | { version: 1; operation: string | null; ok: false; diagnostics: Diagnostic[]; error: { code: Code; message: string } };

const exitCodes = {
  INVALID_REQUEST: 2, UNSUPPORTED: 2, NOT_FOUND: 3, CONFLICT: 3, VALIDATION_FAILED: 4,
  BUILD_FAILED: 4, TEST_FAILED: 5, IO_FAILED: 1,
};
class CommandError extends Error {
  constructor(readonly code: Code, message: string, readonly diagnostics?: ReferenceIssue[]) { super(message); }
}

function within(parent: string, child: string) {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\") && !isAbsolute(rel));
}

async function canonicalDestination(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (error) {
    if (!isMissing(error) || dirname(path) === path) throw error;
    return join(await canonicalDestination(dirname(path)), basename(path));
  }
}

async function externalOutput(output: string, gameDirectory?: string) {
  const destination = await canonicalDestination(output);
  if (gameDirectory && within(gameDirectory, destination)) {
    throw new CommandError("INVALID_REQUEST", "Choose an output directory outside the game installation.");
  }
  await mkdir(destination, { recursive: true });
  return destination;
}

function gameContext(directory: string | undefined, gameKey: ProjectSettings["game"]): BuildContext {
  let game: ReturnType<typeof openGameResources> | undefined;
  let parser: NWScriptParser | undefined;
  const readGame: BuildContext["readGame"] = async (resref, type) => {
    if (!directory) return undefined;
    game ??= openGameResources(directory, gameKey);
    return (await game).read(resref, type);
  };
  return {
    readGame,
    async compile(source, seed, options) {
      if (!parser) {
        if (!directory) throw new Error("Provide gameDir to compile NWScript against the game's nwscript.nss.");
        const header = await readGame("nwscript", RT.nss);
        if (!header?.length) throw new Error("The game installation has no nwscript.nss.");
        parser = new NWScriptParser(new TextDecoder().decode(header));
      }
      return compileNss(parser, source, seed, options);
    },
  };
}

async function openProject(root: string) {
  const manifest = await readFile(join(root, PROJECT_FILE), "utf8");
  const settings = JSON.parse(manifest) as ProjectSettings;
  if (settings?.version !== 1 || !["kotor", "tsl"].includes(settings.game) || typeof settings.name !== "string") {
    throw new CommandError("VALIDATION_FAILED", "Invalid Forge project manifest.");
  }
  return new ProjectSession({ type: "electron", path: root }, settings);
}

async function author(project: ProjectSession, operation: AuthoringOperation, args: AuthoringArguments, context: BuildContext) {
  await refreshResourceIndex(project);
  switch (operation) {
    case "module.import": return importModule(project, args, context.readGame);
    case "module.patch":
    case "resource.patch": return patchDocument(project, operation, args);
    case "globals.declare": return declareGlobals(project, args, context.readGame);
    default: return importAsset(project, operation, args);
  }
}

function checkSteps(steps: Step[]) {
  for (const [index, step] of steps.entries()) {
    if (step.bind || !authoringOperations.includes(step.operation)) {
      throw new CommandError("UNSUPPORTED", `Plan step ${index + 1} uses an unsupported operation or placement binding.`);
    }
  }
}

async function stagePlan(root: string, project: ProjectSession, steps: Step[], context: BuildContext) {
  const stage = await mkdtemp(join(tmpdir(), "forge-story-plan-"));
  try {
    const copy = async (directory: string) => {
      for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        if (ignoredResourcePath(project, path)) continue;
        if (entry.isDirectory()) {
          await mkdir(join(stage, path));
          await copy(path);
        } else if (entry.isFile()) {
          await copyFile(join(root, path), join(stage, path));
        }
      }
    };
    await copy("");
    const staged = await openProject(stage);
    const changes = new Map<string, Uint8Array>();
    for (const [index, step] of steps.entries()) {
      try {
        const files = await author(staged, step.operation, step.arguments, context);
        await publish(stage, files);
        for (const [path, bytes] of files) changes.set(path, bytes);
      } catch (error) {
        throw new CommandError("VALIDATION_FAILED", `Plan step ${index + 1} (${step.operation}): ${message(error)}`);
      }
    }
    return changes;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function run(request: Request) {
  if (request.operation === "capabilities") return { operations, contractVersion: 1 };
  const args = request.arguments;
  const intended = await canonicalDestination(resolve(request.project));
  const gameDirectory = request.gameDir ? await realpath(resolve(request.gameDir)) : undefined;
  if (gameDirectory && (within(gameDirectory, intended) || within(intended, gameDirectory))) {
    throw new CommandError("INVALID_REQUEST", "Use a project directory separate from the game installation.");
  }
  if (request.operation === "project.init") {
    if (request.expectRevision) throw new CommandError("CONFLICT", "A new project has no input revision.");
    const files = await readdir(intended).catch((error: unknown) => { if (isMissing(error)) return [] as string[]; throw error; });
    if (files.length) throw new CommandError("CONFLICT", "Choose an empty directory for the project.");
    if (!request.dryRun) {
      await mkdir(intended, { recursive: true });
      const root = await realpath(intended);
      if (gameDirectory && (within(gameDirectory, root) || within(root, gameDirectory))) {
        throw new CommandError("INVALID_REQUEST", "Use a project directory separate from the game installation.");
      }
      await withProjectLock(root, async () => {
        if ((await readdir(root)).some(file => file !== ".forge-cli.lock")) throw new CommandError("CONFLICT", "The project directory is no longer empty.");
        await publish(root, new Map([[PROJECT_FILE, new TextEncoder().encode(JSON.stringify({
          version: 1, name: args.name, game: args.game,
        }, null, 2) + "\n")]]));
      });
    }
    return { changed: [PROJECT_FILE] };
  }

  const root = await realpath(intended);
  if (gameDirectory && (within(gameDirectory, root) || within(root, gameDirectory))) {
    throw new CommandError("INVALID_REQUEST", "Use a project directory separate from the game installation.");
  }
  const project = await openProject(root);
  const modules = await listProjectModules(project);
  if (args.module && request.operation !== "module.import" && !modules.includes(args.module)) throw new CommandError("NOT_FOUND", `Module ${args.module} does not exist.`);
  const selected = args.module ? [args.module] : modules;
  const context = gameContext(gameDirectory, project.settings.game);
  switch (request.operation) {
    case "game.index":
    case "game.extract": {
      if (!gameDirectory) throw new CommandError("INVALID_REQUEST", "Provide gameDir to access stock resources.");
      const game = await openGameResources(gameDirectory, project.settings.game);
      if (request.operation === "game.index") {
        const start = Number(args.cursor ?? 0);
        if (!Number.isSafeInteger(start) || start < 0) throw new CommandError("INVALID_REQUEST", "Invalid resource cursor.");
        const limit = args.limit ?? 100;
        const query = args.query?.toLowerCase() ?? "";
        const items = game.keys.map(key => ({ resref: key.resRef.toLowerCase(), type: RT.getKeyByValue(key.resType) }))
          .filter(item => /^[a-z0-9_]{1,16}$/.test(item.resref) && item.type && item.resref.includes(query) && (!args.type || args.type === item.type));
        return { items: items.slice(start, start + limit), ...(items.length > start + limit ? { nextCursor: String(start + limit) } : {}) };
      }
      const format = args.format ?? "native";
      if (!["native", "json", "yaml", "csv"].includes(format) || args.resource.module) {
        throw new CommandError("UNSUPPORTED", "Only KEY/BIF, Override, and root talk tables in native, JSON GFF, JRL YAML, or 2DA CSV format are supported.");
      }
      const type = RT[args.resource.type];
      if (typeof type !== "number" || (format === "csv" && type !== RT["2da"]) || (format === "yaml" && type !== RT.jrl)) {
        throw new CommandError("INVALID_REQUEST", "Invalid resource type for this extraction format.");
      }
      const bytes = await game.read(args.resource.resref, type);
      if (!bytes) throw new CommandError("NOT_FOUND", `Game resource ${args.resource.resref}.${args.resource.type} was not found.`);
      const converted = convertGameResource(bytes, format);
      const output = resolve(args.output);
      const destination = await externalOutput(dirname(output), gameDirectory);
      await publish(destination, new Map([[basename(output), converted]]));
      return { artifacts: [artifact(join(destination, basename(output)), converted)] };
    }
    case "project.inspect":
      await refreshResourceIndex(project);
      return { identity: project.settings.name, source: root,
        document: { settings: project.settings, modules, resources: [...project.resourceFiles.values()] } };
    case "module.list":
      return { modules };
    case "module.inspect": {
      await refreshResourceIndex(project);
      return { identity: args.module, source: `modules/${args.module}.json`, document: {
        module: await readModuleDocument(project, args.module),
        resources: [...project.resourceFiles.values()].filter(resource => resource.module === args.module),
      } };
    }
    case "project.validate": {
      if (args.level === "release") throw new CommandError("UNSUPPORTED", "Release validation is not implemented.");
      if (args.level === "references" && !gameDirectory) throw new CommandError("INVALID_REQUEST", "Provide gameDir to verify stock references.");
      try {
        await loadGlobalAssets(project);
        for (const name of selected) {
          const { document } = await readProjectModule(project, name, true, context.readGame);
          const entry = document.ifo.gff.root.fields.find(field => field.label === "Mod_Entry_Area")?.value;
          if (document.ifo.resref !== "module" || document.are.resref !== entry || document.git.resref !== entry) {
            throw new Error(`Entry area resources disagree with module.ifo in ${name}.`);
          }
        }
      } catch (error) { throw new CommandError("VALIDATION_FAILED", message(error)); }
      if (args.level === "references") {
        const diagnostics = await validateReferences(project, selected, context.readGame);
        if (diagnostics.length) throw new CommandError("VALIDATION_FAILED", "Unresolved or invalid project references.", diagnostics);
      }
      return { modules: selected, complete: true };
    }
    case "project.build":
      if (!selected.length) throw new CommandError("VALIDATION_FAILED", "The project has no modules to build.");
      return withProjectLock(root, async () => {
        // A writer may have completed between opening the manifest and taking the lock.
        const current = await openProject(root);
        const before = await revision(root, current);
        if (request.expectRevision && request.expectRevision !== before) throw new CommandError("CONFLICT", "The project revision changed.");
        await loadGlobalAssets(current);
        let plan: Awaited<ReturnType<typeof planProjectBuild>>;
        try {
          plan = await planProjectBuild(current, context, { selected: args.module, format: args.format as BuildFormat });
          await inspectArchives(plan.files);
        } catch (error) { throw new CommandError("BUILD_FAILED", message(error)); }
        if (before !== await revision(root, await openProject(root))) throw new CommandError("CONFLICT", "Project inputs changed during the build.");
        const artifacts = [...plan.files].map(([path, bytes]) => artifact(path, bytes));
        if (!request.dryRun) {
          plan.files.set(PROJECT_FILE, new TextEncoder().encode(JSON.stringify({ ...current.settings, buildOutputs: plan.outputs }, null, 2) + "\n"));
          await publish(root, plan.files, plan.retired);
        }
        return { artifacts, modules: plan.modules };
      });
    case "module.import":
    case "module.patch":
    case "resource.patch":
    case "resource.import":
    case "dialogue.import":
    case "journal.merge":
    case "globals.declare":
    case "table.import":
      return withProjectLock(root, async () => {
        const current = await openProject(root);
        const before = await revision(root, current);
        if (request.expectRevision && request.expectRevision !== before) throw new CommandError("CONFLICT", "The project revision changed.");
        try {
          const files = await author(current, request.operation as AuthoringOperation, args, context);
          if (before !== await revision(root, await openProject(root))) throw new CommandError("CONFLICT", "Project inputs changed during import.");
          if (!request.dryRun) await publish(root, files);
          return { changed: [...files.keys()] };
        } catch (error) {
          if (error instanceof CommandError || isMissing(error)) throw error;
          throw new CommandError("VALIDATION_FAILED", message(error));
        }
      });
    case "story.plan": {
      const file = resolve(args.input);
      const story: unknown = JSON.parse(await readFile(file, "utf8"));
      if (!validateStory(story)) throw new CommandError("INVALID_REQUEST", "Invalid storyline manifest.");
      const manifest = story as { game: string; steps: Step[] };
      if (manifest.game !== project.settings.game) throw new CommandError("VALIDATION_FAILED", "The storyline targets a different game.");
      checkSteps(manifest.steps);
      const steps = manifest.steps.map(step => {
        const paths = ["input", "companion", "dialogueArchive"] as const;
        const arguments_ = { ...step.arguments };
        for (const field of paths) if (arguments_[field]) arguments_[field] = resolve(dirname(file), arguments_[field]);
        return { ...step, arguments: arguments_ };
      });
      return { baseRevision: await revision(root, project), steps };
    }
    case "project.apply":
      checkSteps(args.plan.steps);
      return withProjectLock(root, async () => {
        const current = await openProject(root);
        const before = await revision(root, current);
        if (before !== args.plan.baseRevision || (request.expectRevision && request.expectRevision !== before)) {
          throw new CommandError("CONFLICT", "The plan's project revision changed.");
        }
        const files = await stagePlan(root, current, args.plan.steps, context);
        if (before !== await revision(root, await openProject(root))) throw new CommandError("CONFLICT", "Project inputs changed during the plan.");
        if (!request.dryRun) await publish(root, files);
        return { changed: [...files.keys()] };
      });
    case "dialogue.export": {
      await refreshResourceIndex(project);
      const bytes = await readDialogue(project, args.resource, args.format);
      const output = resolve(args.output);
      const destination = await externalOutput(dirname(output), gameDirectory);
      await publish(destination, new Map([[basename(output), bytes]]));
      return { artifacts: [artifact(join(destination, basename(output)), bytes)] };
    }
    case "build.inspect": {
      const assigned = new Set(selected.flatMap(name => [`${name}.mod`, `${name}.rim`, `${name}_s.rim`]));
      const paths = (project.settings.buildOutputs ?? []).filter(file => outputPath.test(file) &&
        (!file.startsWith("build/modules/") || assigned.has(file.slice("build/modules/".length))));
      if (!paths.some(file => file.startsWith("build/modules/"))) throw new CommandError("NOT_FOUND", "No recorded module builds match the request.");
      const files = new Map<string, Uint8Array>();
      for (const path of paths) files.set(path, await readFile(join(root, path)));
      return { artifacts: [...files].map(([path, bytes]) => artifact(path, bytes)), resources: await inspectArchives(files) };
    }
    case "script.compile": {
      await loadGlobalAssets(project);
      const globals = [...project.globalAssets.values()];
      const module = args.module ? (await readProjectModule(project, args.module, true, context.readGame)).resources : [];
      const inputs = [...new Map([...globals, ...module].filter(resource => resource.type === RT.nss)
        .map(resource => [resourceKey(resource.resref, resource.type), resource])).values()];
      for (const name of args.scripts ?? []) {
        if (!inputs.some(resource => resource.resref === name)) throw new CommandError("NOT_FOUND", `Missing script ${name}.nss.`);
      }
      const scripts = inputs.filter(resource => resource.resref !== "nwscript" && (!args.scripts || args.scripts.includes(resource.resref)));
      const output = resolve(args.output);
      if (gameDirectory && within(gameDirectory, output)) throw new CommandError("INVALID_REQUEST", "Choose an output directory outside the game installation.");
      let compiled: Awaited<ReturnType<typeof compileResources>>;
      try { compiled = await compileResources(scripts, inputs, context); }
      catch (error) { throw new CommandError("BUILD_FAILED", message(error)); }
      const files = new Map(compiled.filter(resource => resource.type === RT.ncs)
        .map(resource => [`${resource.resref}.ncs`, resource.buffer]));
      const destination = await externalOutput(output, gameDirectory);
      await publish(destination, files);
      return {
        artifacts: [...files].map(([path, bytes]) => artifact(join(destination, path), bytes)),
        skipped: scripts.filter(resource => !files.has(`${resource.resref}.ncs`)).map(resource => resource.resref),
      };
    }
  }
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const contractOperations = new Set(schema.$defs.request.oneOf.map(branch => branch.properties.operation.enum[0]));

export async function execute(input: unknown): Promise<Response> {
  const candidate = (input as Partial<Request>)?.operation;
  const operation = typeof candidate === "string" && contractOperations.has(candidate) ? candidate : null;
  try {
    if (!operation || !validate(input)) throw new CommandError("INVALID_REQUEST", "Request does not match the Forge CLI v1 schema.");
    if (!operations.includes(operation as Operation)) throw new CommandError("UNSUPPORTED", `${operation} is specified but not implemented.`);
    const request = input as Request;
    const result = await run(request);
    const root = operation !== "capabilities" && !(operation === "project.init" && request.dryRun)
      ? await realpath(resolve(request.project)) : undefined;
    return { version: 1, operation: request.operation, ok: true, diagnostics: [], result,
      ...(root ? { revision: await revision(root, await openProject(root)) } : {}) };
  } catch (error) {
    const code = error instanceof CommandError ? error.code
      : isMissing(error) ? "NOT_FOUND"
      : (error as NodeJS.ErrnoException)?.code === "EEXIST" ? "CONFLICT" : "IO_FAILED";
    return { version: 1, operation, ok: false, error: { code, message: message(error) },
      diagnostics: error instanceof CommandError && error.diagnostics || [{ severity: "error", code, message: message(error) }] };
  }
}

export async function main(args: string[]) {
  if (!args.length || args[0] === "--help") {
    stdout.write("Usage: scripts/forge call --json < request.json\n       scripts/forge capabilities\n");
    return;
  }
  const writeLog = console.log;
  console.log = (...values) => stderr.write(values.join(" ") + "\n");
  let result: Response;
  try {
    if (args.length === 1 && args[0] === "capabilities") result = await execute({ version: 1, operation: "capabilities", arguments: {} });
    else if (args.length === 2 && args[0] === "call" && args[1] === "--json") {
      let body = "";
      stdin.setEncoding("utf8");
      for await (const chunk of stdin) body += chunk;
      result = await execute(JSON.parse(body));
    } else result = await execute(null);
  } catch { result = await execute(null); }
  finally { console.log = writeLog; }
  stdout.write(JSON.stringify(result) + "\n");
  process.exitCode = result.ok === false ? exitCodes[result.error.code] : 0;
}
