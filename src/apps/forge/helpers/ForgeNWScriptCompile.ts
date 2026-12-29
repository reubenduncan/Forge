import * as path from "path";
import * as KotOR from "@/apps/forge/KotOR";
import { ForgeState } from "@/apps/forge/states/ForgeState";
import { ProjectFileSystem } from "@/apps/forge/ProjectFileSystem";
import { compileNss, resolveIncludesForNss as resolveIncludes } from "./compileNss";

const COMPILED_DIR = "ncs";

/** Normalize project-relative paths to POSIX-style slashes. */
export function normalizeProjectRelativePath(projectRelPath: string): string {
  return projectRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
}

async function readGameInclude(resref: string) {
  const key = KotOR.KEYManager.Key.getFileKey(resref, KotOR.ResourceTypes.nss);
  const buffer = key && await KotOR.KEYManager.Key.getFileBuffer(key);
  return buffer ? new TextDecoder().decode(buffer) : undefined;
}

export function resolveIncludesForNss(source: string, seed = new Map<string, string>(),
  readInclude = readGameInclude) {
  return resolveIncludes(source, seed, readInclude);
}
export type { CompileNssSourceResult } from "./compileNss";

export function compileNssSource(rootSource: string, includeMapSeed = new Map<string, string>(),
  options: { readInclude?: (resref: string) => Promise<string | undefined>; skipIncludeOnly?: boolean } = {}) {
  return compileNss(ForgeState.nwScriptParser, rootSource, includeMapSeed, {
    readInclude: options.readInclude ?? readGameInclude,
    skipIncludeOnly: options.skipIncludeOnly,
  });
}

export interface BulkProjectNssFailure {
  relativePath: string;
  messages: string[];
}

export interface BulkProjectNssCompileOutcome {
  total: number;
  succeeded: number;
  failed: number;
  abortedReason?: string;
  failures: BulkProjectNssFailure[];
  written: string[];
}

function basenameLower(p: string): string {
  return path.posix.basename(normalizeProjectRelativePath(p)).toLowerCase();
}

/** True if bulk should compile this NSS (mirror external bulk_compile.bat skips). */
export function shouldBulkCompileProjectNssPath(projectRelPath: string): boolean {
  const norm = normalizeProjectRelativePath(projectRelPath);
  const firstSeg = norm.split("/").filter(Boolean)[0] ?? "";
  if (firstSeg.toLowerCase() === COMPILED_DIR) return false;

  const ext = path.posix.extname(norm).toLowerCase();
  if (ext !== ".nss") return false;

  const base = basenameLower(norm);
  if (base === "nwscript.nss") return false;

  return true;
}

/** Destination under project root: `{COMPILED_DIR}/<mirror>.ncs`. */
export function compiledNcsPathForProjectNss(projectRelNss: string): string {
  const norm = normalizeProjectRelativePath(projectRelNss);
  const dir = path.posix.dirname(norm);
  const baseNoExt = path.posix.basename(norm, ".nss");
  const leaf = `${baseNoExt}.ncs`;
  if (dir === "." || dir === "") return path.posix.join(COMPILED_DIR, leaf);
  return path.posix.join(COMPILED_DIR, dir, leaf);
}

async function mkdirParentOfProjectRelativeFile(projectRelTargetPath: string): Promise<boolean> {
  const norm = normalizeProjectRelativePath(projectRelTargetPath);
  const dirOnly = path.posix.dirname(norm);
  if (!dirOnly || dirOnly === ".") return true;
  const nativeDir = dirOnly.split("/").join(path.sep);
  return ProjectFileSystem.mkdir(nativeDir, { recursive: true });
}

/** Recursively enumerate `.nss`, compile with `{COMPILED_DIR}/` mirrored output. */
export async function compileAllNssInProject(): Promise<BulkProjectNssCompileOutcome> {
  if (!ProjectFileSystem.rootDirectoryPath && !ProjectFileSystem.rootDirectoryHandle) {
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      abortedReason: "No project folder is open.",
      failures: [],
      written: [],
    };
  }

  let allPaths: string[];
  try {
    allPaths = await ProjectFileSystem.readdir("", { recursive: true });
  } catch (e: any) {
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      abortedReason: e?.message || "Failed to list project files.",
      failures: [],
      written: [],
    };
  }

  const nssPaths = [...new Set(allPaths.map(normalizeProjectRelativePath))].filter((p) =>
    shouldBulkCompileProjectNssPath(p)
  );
  nssPaths.sort();

  const failures: BulkProjectNssFailure[] = [];
  const written: string[] = [];
  let succeeded = 0;

  for (const relPath of nssPaths) {
    try {
      console.log("[Compile all NSS]", relPath, "->", compiledNcsPathForProjectNss(relPath));
      let raw: Uint8Array | undefined;
      try {
        raw = await ProjectFileSystem.readFile(relPath);
      } catch {
        failures.push({
          relativePath: relPath,
          messages: ["Could not read file."],
        });
        continue;
      }
      if (!raw || !raw.length) {
        failures.push({ relativePath: relPath, messages: ["Empty or unreadable file."] });
        continue;
      }

      const rootSource = new TextDecoder().decode(raw);
      const result = await compileNssSource(rootSource, new Map());

      if (!result.ok || !result.ncs) {
        const messages =
          result.errors.length > 0
            ? result.errors.map((ev: any) => ev?.message || String(ev))
            : ["Compilation produced no bytecode."];
        failures.push({ relativePath: relPath, messages });
        continue;
      }

      const outRel = compiledNcsPathForProjectNss(relPath);
      const mk = await mkdirParentOfProjectRelativeFile(outRel);
      if (!mk) {
        failures.push({
          relativePath: relPath,
          messages: [`Could not create output directory for ${outRel}`],
        });
        continue;
      }

      try {
        const okWrite = await ProjectFileSystem.writeFile(outRel, result.ncs);
        if (!okWrite) {
          failures.push({ relativePath: relPath, messages: [`Failed writing ${outRel}`] });
          continue;
        }
      } catch (we: any) {
        failures.push({
          relativePath: relPath,
          messages: [we?.message ? `Write failed: ${we.message}` : "Write failed."],
        });
        continue;
      }

      written.push(outRel);
      succeeded++;
    } catch (iterationErr: any) {
      failures.push({
        relativePath: relPath,
        messages: [iterationErr?.message ?? String(iterationErr)],
      });
    }
  }

  return {
    total: nssPaths.length,
    succeeded,
    failed: failures.length,
    failures,
    written,
  };
}
