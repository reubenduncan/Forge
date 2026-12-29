import { isDeepStrictEqual } from "node:util";

export type JsonPatch = { op: "add" | "remove" | "replace" | "move" | "copy" | "test"; path: string; from?: string; value?: unknown };

function pointer(path: string) {
  if (!path) return [];
  if (!path.startsWith("/") || /~(?![01])/.test(path)) throw new Error(`Invalid JSON pointer ${path}.`);
  const parts = path.slice(1).split("/").map(segment => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (parts.some(key => ["__proto__", "prototype", "constructor"].includes(key))) throw new Error(`Unsafe JSON pointer ${path}.`);
  return parts;
}

function keyIn(container: any, key: string, adding: boolean) {
  if (!container || typeof container !== "object") throw new Error("JSON patch parent is not a container.");
  if (!Array.isArray(container)) {
    if (!adding && !Object.hasOwn(container, key)) throw new Error(`JSON patch field ${key} does not exist.`);
    return key;
  }
  if (adding && key === "-") return container.length;
  const index = Number(key);
  if (!/^(0|[1-9]\d*)$/.test(key) || index >= container.length + Number(adding)) throw new Error(`Invalid JSON patch index ${key}.`);
  return index;
}

export function applyJsonPatch<T>(input: T, patch: readonly JsonPatch[]): T {
  let document: any = structuredClone(input);
  const get = (segments: string[]) => segments.reduce((value, part) => value[keyIn(value, part, false)], document);
  const edit = (segments: string[], op: "add" | "remove" | "replace", value?: unknown) => {
    if (!segments.length) {
      if (op === "remove") throw new Error("Removing the document root is unsupported.");
      document = value;
      return;
    }
    const parent = get(segments.slice(0, -1));
    const key = keyIn(parent, segments.at(-1), op === "add");
    if (Array.isArray(parent) && op !== "replace") parent.splice(Number(key), Number(op === "remove"), ...(op === "add" ? [value] : []));
    else if (op === "remove") delete parent[key];
    else parent[key] = value;
  };
  for (const step of patch) {
    const destination = pointer(step.path);
    switch (step.op) {
      case "test":
        if (!isDeepStrictEqual(get(destination), step.value)) throw new Error(`JSON patch test failed at ${step.path}.`);
        break;
      case "copy":
      case "move": {
        const source = pointer(step.from);
        const value = structuredClone(get(source));
        if (step.op === "move") edit(source, "remove");
        edit(destination, "add", value);
        break;
      }
      default:
        edit(destination, step.op, structuredClone(step.value));
    }
  }
  return document;
}
