import { NWScriptCompiler } from "@/nwscript/compiler/NWScriptCompiler";
import type { NWScriptParser } from "@/nwscript/compiler/NWScriptParser";

type ReadNssInclude = (resref: string) => Promise<string | undefined>;

function includeNames(source: string) {
  // Keep quoted strings intact while removing line and block comments.
  const code = source.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : token.replace(/[^\n]/g, " "));
  return [...code.matchAll(/^\s*#\s*include\s*"?([\w.]+)"?/gm)].map(match => match[1]);
}

/** Resolve transitive includes before the source that depends on them. */
export async function resolveIncludesForNss(
  code: string,
  includeMap: Map<string, string> = new Map(),
  readInclude: ReadNssInclude = async () => undefined,
): Promise<Map<string, string>> {
  const visiting = new Set<string>();
  const normalize = (name: string) => name.replace(/\.nss$/i, "").toLowerCase();
  const known = new Set([...includeMap.keys()].map(normalize));
  const loadInclude = async (name: string) => {
    const resref = normalize(name);
    if (known.has(resref) || visiting.has(resref)) return;
    visiting.add(resref);
    const source = await readInclude(resref);
    if (source !== undefined) {
      for (const nested of includeNames(source)) await loadInclude(nested);
      includeMap.set(resref, source);
    }
    known.add(resref);
    visiting.delete(resref);
  };
  for (const name of includeNames(code)) await loadInclude(name);
  return includeMap;
}

export type CompileNssSourceResult = {
  ok: boolean;
  skipped?: boolean;
  ncs?: Uint8Array;
  errors: any[];
  includeMap: Map<string, string>;
  mergedCode: string;
};

/** Parse + compile NSS source using shared Forge NWScript pipeline (same as editor).
 * Compiler and include resolution never throw — failures are surfaced in `errors` so bulk runs can continue.
 */
export async function compileNss(
  parser: NWScriptParser,
  rootSource: string,
  includeMapSeed: Map<string, string> = new Map(),
  options: { readInclude?: ReadNssInclude; skipIncludeOnly?: boolean } = {},
): Promise<CompileNssSourceResult> {
  try {
    if (!parser) throw new Error("The NWScript compiler is not ready.");
    if (options.skipIncludeOnly) {
      parser.errors = [];
      const ast = parser.parseAST(rootSource);
      if (!ast) {
        return { ok: false, errors: [...parser.errors], includeMap: includeMapSeed, mergedCode: rootSource };
      }
      const executable = ast.statements.some(statement => statement.type === "function" && !statement.header_only &&
        (statement.name === "main" || statement.name === "StartingConditional"));
      if (!executable) return { ok: false, skipped: true, errors: [], includeMap: includeMapSeed, mergedCode: rootSource };
    }
    const includeMap = await resolveIncludesForNss(rootSource, includeMapSeed, options.readInclude);
    const mergedCode = [[...includeMap.values()].join("\n"), rootSource].join("\n");
    parser.parseScript(mergedCode);

    if (parser.errors.length) {
      return {
        ok: false,
        errors: [...parser.errors],
        includeMap,
        mergedCode,
      };
    }

    const nwScriptCompiler = new NWScriptCompiler(parser.program as any);
    let buffer: Uint8Array | undefined;
    try {
      buffer = nwScriptCompiler.compile();
    } catch (compileErr: any) {
      return {
        ok: false,
        errors: [
          {
            type: "compile_throw",
            message: compileErr?.message ?? String(compileErr),
          },
        ],
        includeMap,
        mergedCode,
      };
    }

    if (!buffer) {
      return { ok: false, errors: [], includeMap, mergedCode };
    }

    return { ok: true, ncs: buffer, errors: [], includeMap, mergedCode };
  } catch (e: any) {
    return {
      ok: false,
      errors: [{ type: "compile", message: e?.message ?? String(e) }],
      includeMap: new Map(includeMapSeed),
      mergedCode: "",
    };
  }
}
