import * as KotOR from "@/KotOR";
import { blankDialogue } from "./dialogueSource";
import { addLink, appendNode, branches, nodes, nodeText, opposite, setField, type NodeKind, type NodeRef } from "./dialogueGraph";

const DT = KotOR.GFFDataType;
const kinds = ["entry", "reply"] as const;
const graphLists = ["StartingList", "EntryList", "ReplyList"];
const endScripts = { end: "EndConversation", abort: "EndConverAbort" } as const;

type Line = { number: number; text: string };
type Link = { line: Line; target: string; conditions: string[]; either: boolean };
type Block = { links: Link[]; properties: Map<string, Line> };
type NodeBlock = Block & { kind: NodeKind };

function value(node: KotOR.GFFStruct, label: string) {
  return String(node.getFieldByLabel(label)?.getValue() ?? "");
}

function encoded(text: string) {
  return !text || text.trim() !== text || /[\r\n]/.test(text) || text.startsWith('"') ? JSON.stringify(text) : text;
}

function scripts(first: string, second: string, separator = " ") {
  return second ? `${first || "-"}${separator}${second}` : first;
}

export function exportDialogueText(root: KotOR.GFFStruct) {
  const linkLines = (parent?: NodeRef) => branches(root, parent).map(({ kind, link }) => {
    const index = Number(value(link, "Index"));
    if (!value(link, "Index") || !nodes(root, kind)[index]) throw new Error(`Invalid link to ${kind} ${index}.`);
    const condition = (label: string, negate: string) => {
      const script = value(link, label);
      return script && Number(value(link, negate)) ? `!${script}` : script;
    };
    const when = scripts(condition("Active", "Not"), condition("Active2", "Not2"),
      Number(value(link, "Logic")) ? " || " : " && ");
    const prefix = parent?.kind === "entry" ? "* " : "";
    return `${prefix}-> ${kind}_${index}${when ? ` ? ${when}` : ""}`;
  });

  const output = ["// Forge dialogue text", "=== start ==="];
  for (const [key, field] of Object.entries(endScripts)) {
    const script = value(root, field);
    if (script) output.push(`@${key} ${script}`);
  }
  output.push(...linkLines());
  for (const kind of kinds) {
    nodes(root, kind).forEach((node, index) => {
      output.push("", `=== ${kind} ${kind}_${index} ===`);
      for (const tag of ["Speaker", "Listener"]) {
        const text = value(node, tag);
        if (text) output.push(`@${tag.toLowerCase()} ${encoded(text)}`);
      }
      output.push(`: ${encoded(nodeText(node))}`);
      const action = scripts(value(node, "Script"), value(node, "Script2"));
      if (action) output.push(`@action ${action}`);
      output.push(...linkLines({ kind, node }));
    });
  }
  return output.join("\n") + "\n";
}

function invalid(line: Line, message: string): never {
  throw new Error(`Line ${line.number} — ${message}`);
}

function readText(line: Line) {
  if (!line.text.startsWith('"')) return line.text;
  try {
    const result: unknown = JSON.parse(line.text);
    if (typeof result === "string") return result;
  } catch {
    // Report the source line below.
  }
  return invalid(line, "Expected a quoted string.");
}

function readScript(script: string, line: Line) {
  if (!/^[a-z0-9_]{1,16}$/i.test(script)) invalid(line, `Invalid script ResRef "${script}".`);
  return script;
}

function parseDialogue(input: string) {
  const start: Block = { links: [], properties: new Map() };
  const blocks = new Map<string, NodeBlock>();
  let block: Block | undefined;
  let hasStart = false;

  for (const [index, raw] of input.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = { number: index + 1, text: raw.trim() };
    if (!line.text || line.text.startsWith("//")) continue;
    if (/^===\s+start\s+===$/.test(line.text)) {
      if (hasStart) invalid(line, "Duplicate start section.");
      hasStart = true;
      block = start;
      continue;
    }
    const header = /^===\s+(entry|reply)\s+([\w-]+)\s+===$/.exec(line.text);
    if (header) {
      const [, kind, id] = header;
      if (blocks.has(id)) invalid(line, `Duplicate node ID "${id}".`);
      const node: NodeBlock = { kind: kind as NodeKind, links: [], properties: new Map() };
      block = node;
      blocks.set(id, node);
      continue;
    }
    if (!block) invalid(line, "Expected a start, entry, or reply section.");
    const link = /^(?:\*\s+)?->\s+([\w-]+)(?:\s*\?\s*(\S+?)(?:\s*(&&|\|\|)\s*(\S+))?)?$/.exec(line.text);
    if (link) {
      block.links.push({ line, target: link[1], conditions: [link[2], link[4]], either: link[3] === "||" });
      continue;
    }
    const property = /^@(speaker|listener|action|end|abort)\s+(.+)$/.exec(line.text);
    const key = line.text.startsWith(":") ? "text" : property?.[1];
    const allowed = block === start ? ["end", "abort"] : ["speaker", "listener", "action", "text"];
    if (!allowed.includes(key)) invalid(line, "Unknown dialogue statement.");
    if (block.properties.has(key)) invalid(line, `Duplicate "${key}" statement.`);
    block.properties.set(key, { ...line, text: key === "text" ? line.text.slice(1).trimStart() : property[2] });
  }

  if (!hasStart) throw new Error("Expected a section named === start ===.");
  return { start, blocks };
}

export function importDialogueText(input: string, current?: KotOR.GFFObject) {
  const { start, blocks } = parseDialogue(input);
  const gff = current ? new KotOR.GFFObject(current.getExportBuffer()) : blankDialogue();
  const root = gff.RootNode;
  for (const label of graphLists) {
    root.removeFieldByLabel(label);
    root.addField(new KotOR.GFFField(DT.LIST, label));
  }

  for (const [tag, label] of Object.entries(endScripts)) {
    const line = start.properties.get(tag);
    if (line) setField(root, label, DT.RESREF, readScript(line.text, line));
  }
  const refs = new Map<string, NodeRef>();
  for (const [id, block] of blocks) {
    const target = appendNode(root, block.kind);
    refs.set(id, target);
    for (const [key, line] of block.properties) {
      if (key === "text") {
        target.node.getFieldByLabel("Text").getCExoLocString().addSubString(readText(line));
      } else if (key === "action") {
        const actions = line.text.split(/\s+/);
        if (actions.length > 2) invalid(line, "Expected one or two action scripts.");
        actions.forEach((script, index) => {
          if (script !== "-") setField(target.node, index ? "Script2" : "Script", DT.RESREF, readScript(script, line));
        });
      } else {
        setField(target.node, key === "speaker" ? "Speaker" : "Listener", DT.CEXOSTRING, readText(line));
      }
    }
  }

  const incoming = new Set<NodeRef>();
  const connect = (block: Block, parent?: NodeRef) => {
    for (const { line, target, conditions, either } of block.links) {
      const destination = refs.get(target);
      if (!destination) invalid(line, `Unknown node "${target}".`);
      const expected = parent ? opposite(parent.kind) : "entry";
      if (destination.kind !== expected) invalid(line, `Expected a link to an ${expected} node.`);
      const { link } = addLink(root, destination, parent);
      if (parent && incoming.has(destination)) setField(link, "IsChild", DT.BYTE, 1);
      incoming.add(destination);
      conditions.forEach((condition, index) => {
        if (!condition || condition === "-") return;
        const negated = condition.startsWith("!");
        const script = readScript(negated ? condition.slice(1) : condition, line);
        setField(link, index ? "Active2" : "Active", DT.RESREF, script);
        if (negated) setField(link, index ? "Not2" : "Not", DT.BYTE, 1);
      });
      if (either) setField(link, "Logic", DT.BYTE, 1);
    }
  };

  connect(start);
  for (const [id, block] of blocks) connect(block, refs.get(id));
  return gff;
}
