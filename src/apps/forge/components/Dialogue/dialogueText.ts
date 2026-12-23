import * as KotOR from "@/KotOR";
import { blankDialogue } from "./dialogueSource";
import { addLink, appendNode, branches, nodes, nodeText, opposite, setField, type DialogueLink, type NodeKind, type NodeRef } from "./dialogueGraph";

const DT = KotOR.GFFDataType;
const graphLists = ["StartingList", "EntryList", "ReplyList"];
const endScripts = { end: "EndConversation", abort: "EndConverAbort" } as const;

type Line = { number: number; text: string };
type Link = { line: Line; target: string; conditions: string[]; either: boolean };
type Block = { links: Link[]; properties: Map<string, Line> };
type NodeBlock = Block & { kind: NodeKind };

function value(node: KotOR.GFFStruct, label: string) {
  return String(node.getFieldByLabel(label)?.getValue() ?? "");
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
  if (script.length > 16) invalid(line, `KotOR script ResRef "${script}" has ${script.length} characters. Use a compiled script with a name of at most 16 characters.`);
  if (!/^[a-z0-9_]+$/i.test(script)) invalid(line, `Invalid script ResRef "${script}".`);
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

function importLegacyDialogueText(input: string, current?: KotOR.GFFObject) {
  const { start, blocks } = parseDialogue(input);
  const gff = blankGraph(current);
  const root = gff.RootNode;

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

function blankGraph(current?: KotOR.GFFObject) {
  const gff = current ? new KotOR.GFFObject(current.getExportBuffer()) : blankDialogue();
  const root = gff.RootNode;
  for (const label of graphLists) {
    root.removeFieldByLabel(label);
    root.addField(new KotOR.GFFField(DT.LIST, label));
  }

  return gff;
}

type InkLine = Line & {
  children: InkLine[];
  choice: boolean;
  divert?: string;
  tags: Map<string, string>;
};

function stripComments(input: string) {
  // Match quoted literals first so exported text can contain comment markers.
  return input.replace(/"(?:\\.|[^"\\\r\n])*"|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (part, offset: number) => {
    if (part.startsWith('"')) return part;
    if (part.startsWith("/*") && !part.endsWith("*/")) {
      throw new Error(`Line ${input.slice(0, offset).split("\n").length} — Unclosed block comment.`);
    }
    return part.replace(/[^\r\n]/g, "");
  });
}

// Each arm describes one ordered KotOR link. Ink expressions beyond the
// shared script-call subset can specify their KotOR equivalent on the divert.
function conditionFromInk(expression: string, line: Line) {
  const predicate = '(not\\s+|!)?\\s*(?:forge_condition\\(\\s*"([a-z0-9_]+)"\\s*\\)|([a-z0-9_]+)\\(\\s*\\))';
  const match = new RegExp(`^${predicate}(?:\\s*(and|or|&&|\\|\\|)\\s*${predicate})?$`, "i").exec(expression);
  if (!match) invalid(line, "This Ink expression needs a # @condition tag naming its KotOR script.");
  const scriptName = (name: string) => {
    if (name.length > 16) {
      invalid(line, `Ink function "${name}" is ${name.length} characters long. Add # @condition with the name of a compiled KotOR script of at most 16 characters.`);
    }
    return name;
  };
  const first = `${match[1] ? "!" : ""}${scriptName(match[2] ?? match[3])}`;
  if (!match[4]) return first;
  const operator = /^(and|&&)$/i.test(match[4]) ? "&&" : "||";
  return `${first} ${operator} ${match[5] ? "!" : ""}${scriptName(match[6] ?? match[7])}`;
}

type ConditionalArm = { line: Line; expression: string; hasDivert: boolean };

function parseInk(input: string) {
  const knots = new Map<string, InkLine[]>();
  const preamble: InkLine[] = [];
  let lines = preamble;
  let stack: { indent: number; line: InkLine }[] = [];
  let choiceDepths: number[] = [];
  let conditional: { line: Line; indent: number; arm?: ConditionalArm } | undefined;

  for (const [index, raw] of input.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = { number: index + 1, text: raw.trim() };
    if (!line.text) continue;
    if (!conditional && lines === preamble && /^(?:EXTERNAL\s+\w+\(.*\)|(?:VAR|CONST)\s+\w+\s*=.+)$/.test(line.text)) continue;
    const indentation = raw.match(/^\s*/)[0].replace(/\t/g, "    ").length;
    if (line.text === "{" && !conditional) {
      conditional = { line, indent: indentation };
      continue;
    }
    if (conditional && line.text === "}") {
      if (!conditional.arm?.hasDivert) invalid(line, "A conditional block needs at least one arm with a divert.");
      conditional = undefined;
      continue;
    }
    const arm = conditional && /^-\s*(.+?):\s*(->.*)?$/.exec(line.text);
    if (arm) {
      const previous = conditional.arm;
      if (previous && !previous.hasDivert) invalid(previous.line, "Each conditional arm needs one divert.");
      if (previous?.expression === "else") invalid(line, "The else arm must be last.");
      conditional.arm = { line: { ...line }, expression: arm[1].trim(), hasDivert: false };
      line.text = arm[2]?.trim() ?? "";
      if (!line.text) continue;
    }
    const heading = /^={2,}\s*([\w-]+)\s*=*$/.exec(line.text);
    if (heading) {
      const name = heading[1];
      if (knots.has(name) || name === "DONE" || name === "END") invalid(line, `Invalid or duplicate knot "${name}".`);
      lines = [];
      knots.set(name, lines);
      stack = [];
      choiceDepths = [];
      continue;
    }
    const choice = /^([*+]+)(?:\s+|$)/.exec(line.text);
    const choiceText = choice ? line.text.slice(choice[0].length) : line.text;
    const choiceCondition = choice && /^\{\s*(.*?)\s*\}\s*/.exec(choiceText);
    const body = choiceCondition ? choiceText.slice(choiceCondition[0].length) : choiceText;
    const tags = new Map<string, string>();
    const parts = body.match(/"(?:\\.|[^"\\])*"|\[([^\]"]|"(?:\\.|[^"\\])*")*\]|[^"#\[]+|[#\[]/g) ?? [];
    const sections = [""];
    for (const part of parts) {
      if (part === "#") sections.push("");
      else sections[sections.length - 1] += part;
    }
    const flow = sections[0].trim();
    const divertPattern = /(?:^|\s)->\s*([\w-]+)\s*$/;
    const flowDivert = divertPattern.exec(flow);
    // Allow a trailing divert after inline tags as well as before them.
    const lastTag = sections.length - 1;
    const taggedDivert = !flowDivert && lastTag > 0 ? divertPattern.exec(sections[lastTag]) : null;
    if (taggedDivert) sections[lastTag] = sections[lastTag].slice(0, taggedDivert.index);
    for (const tag of sections.slice(1)) {
      const match = /^\s*@([\w.-]+)(?:\s+(.*?))?\s*$/.exec(tag);
      if (!match) continue; // Other Ink tags have no KotOR equivalent.
      if (tags.has(match[1])) invalid(line, `Duplicate tag "${match[1]}".`);
      tags.set(match[1], match[2] ?? "");
    }
    if (choiceCondition && !tags.has("condition") && !tags.has("if")) {
      tags.set("condition", conditionFromInk(choiceCondition[1], line));
    }
    const divert = flowDivert ?? taggedDivert;
    let prose = (flowDivert ? flow.slice(0, flowDivert.index) : flow).trim();
    if (choice && prose.startsWith("[") && prose.endsWith("]")) prose = prose.slice(1, -1);
    const item: InkLine = { ...line, text: prose, children: [], choice: !!choice, divert: divert?.[1], tags };
    if (conditional) {
      const arm = conditional.arm;
      if (!arm || arm.hasDivert || item.choice || item.text || !item.divert) {
        invalid(line, "Each conditional arm must contain exactly one divert.");
      }
      arm.hasDivert = true;
      if (arm.expression !== "else" && arm.expression !== "true" &&
          !tags.has("condition") && !tags.has("if")) {
        tags.set("condition", conditionFromInk(arm.expression, arm.line));
      }
    }
    // Indentation attaches a choice's body. Repeated markers also identify
    // nested choices, including when an Ink author leaves them flush left.
    let indent = conditional?.indent ?? indentation;
    if (choice) {
      const depth = choice[1].length;
      if (depth > 1 && choiceDepths[depth - 2] !== undefined) {
        indent = Math.max(indent, choiceDepths[depth - 2] + 1);
      }
      choiceDepths[depth - 1] = indent;
      choiceDepths.length = depth;
    }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]?.line;
    (parent ? parent.children : lines).push(item);
    stack.push({ indent, line: item });
  }
  if (conditional) invalid(conditional.line, "Unclosed conditional block.");
  return { knots, preamble };
}

const nodeAliases = [
  ["speaker", "Speaker", DT.CEXOSTRING],
  ["listener", "Listener", DT.CEXOSTRING],
  ["vo", "VO_ResRef", DT.RESREF],
  ["sound", "Sound", DT.RESREF],
  ["comment", "Comment", DT.CEXOSTRING],
  ["quest", "Quest", DT.CEXOSTRING],
] as const;

const reserved = {
  node: new Set<string>(["Text", "Script", "Script2", ...nodeAliases.map(([, label]) => label)]),
  link: new Set(["Index", "IsChild", "Active", "Active2", "Not", "Not2", "Logic"]),
  root: new Set<string>(Object.values(endScripts)),
};
type Scope = keyof typeof reserved;

const ranges = new Map<number, readonly [number, number]>([
  [DT.BYTE, [0, 255]], [DT.CHAR, [0, 255]], [DT.WORD, [0, 65535]], [DT.SHORT, [-32768, 32767]],
  [DT.DWORD, [0, 4294967295]], [DT.INT, [-2147483648, 2147483647]],
]);

function scalarType(type: number) {
  return ranges.has(type) || [DT.FLOAT, DT.DOUBLE, DT.CEXOSTRING, DT.RESREF].includes(type);
}

function writeScalarTags(struct: KotOR.GFFStruct, line: InkLine, scope: Scope) {
  for (const [tag, metadata] of line.tags) {
    if (!tag.startsWith(`${scope}.`)) continue;
    const label = tag.slice(scope.length + 1);
    const match = /^(\w+)\s+(.+)$/.exec(metadata);
    if (!/^[\w-]{1,16}$/.test(label) || reserved[scope].has(label) || !match) {
      invalid(line, `Expected a scalar field as # @${scope}.Field TYPE value.`);
    }
    const type = DT[match[1].toUpperCase() as keyof typeof DT];
    if (!scalarType(type)) invalid(line, `Unsupported scalar type "${match[1]}".`);
    const existing = struct.getFieldByLabel(label);
    if (existing && !scalarType(existing.getType())) invalid(line, `"${label}" is a structured GFF field.`);
    if (existing && existing.getType() !== type) struct.removeFieldByLabel(label);
    const raw = match[2];
    if (type === DT.CEXOSTRING || type === DT.RESREF) {
      const text = readText({ ...line, text: raw });
      setField(struct, label, type, type === DT.RESREF && text ? readScript(text, line) : text);
    } else {
      const number = Number(raw);
      const range = ranges.get(type);
      if (!Number.isFinite(number) || (type === DT.FLOAT && !Number.isFinite(Math.fround(number))) ||
        (range && (!Number.isInteger(number) || number < range[0] || number > range[1]))) {
        invalid(line, `Invalid ${match[1]} value for "${label}".`);
      }
      setField(struct, label, type, number);
    }
  }
}

function scalarTags(struct: KotOR.GFFStruct, scope: Scope) {
  return struct.getFields().flatMap(field => {
    const label = field.getLabel();
    const type = field.getType();
    if (reserved[scope].has(label) || !scalarType(type) || !/^[\w-]{1,16}$/.test(label)) return [];
    const data = field.getValue();
    if (typeof data === "number" && !Number.isFinite(data)) return [];
    if (scope === "node" && ((label === "Delay" && data === 0xffffffff) || (label === "PlotIndex" && data === -1))) return [];
    return [`# @${scope}.${label} ${DT[type]} ${encoded(String(data ?? ""))}`];
  });
}

function fieldTags(node: NodeRef, line: InkLine) {
  if (line.text) node.node.getFieldByLabel("Text").getCExoLocString().addSubString(readText(line));
  for (const [tag, label, type] of nodeAliases) {
    const tagged = line.tags.get(tag);
    if (tagged === undefined) continue;
    const text = readText({ ...line, text: tagged });
    setField(node.node, label, type, type === DT.RESREF && text ? readScript(text, line) : text);
  }
  writeScalarTags(node.node, line, "node");
  const actions = line.tags.get("action")?.split(/\s+/) ?? [];
  if (actions.length > 2) invalid(line, "Expected one or two action scripts.");
  actions.forEach((script, index) => {
    if (script !== "-") setField(node.node, index ? "Script2" : "Script", DT.RESREF, readScript(script, line));
  });
}

function linkTags(link: KotOR.GFFStruct, line?: InkLine) {
  if (!line) return;
  writeScalarTags(link, line, "link");
  const condition = line.tags.get("condition") ?? line.tags.get("if");
  if (condition === undefined) return;
  const match = /^(\S+?)(?:\s*(&&|\|\|)\s*(\S+))?$/.exec(condition);
  if (!match) invalid(line, "Expected one condition script or two joined by && or ||.");
  for (const [index, script] of [match[1], match[3]].entries()) {
    if (!script || script === "-") continue;
    const negated = script.startsWith("!");
    setField(link, index ? "Active2" : "Active", DT.RESREF, readScript(negated ? script.slice(1) : script, line));
    if (negated) setField(link, index ? "Not2" : "Not", DT.BYTE, 1);
  }
  if (match[2] === "||") setField(link, "Logic", DT.BYTE, 1);
}

function importInk(input: string, current?: KotOR.GFFObject) {
  const { knots, preamble } = parseInk(input);
  const gff = blankGraph(current);
  const root = gff.RootNode;
  const destinations = new Map<string, NodeRef>();
  const incoming = new Set<NodeRef>();
  const implicitReplies = new Map<NodeRef, NodeRef>();
  const pending: { from?: NodeRef; line?: InkLine; target?: NodeRef }[] = [];

  const connect = (node: NodeRef, parent?: NodeRef, line?: InkLine) => {
    const { link } = addLink(root, node, parent);
    if (parent && incoming.has(node)) setField(link, "IsChild", DT.BYTE, 1);
    incoming.add(node);
    linkTags(link, line);
  };
  const queue = (target: NodeRef, from?: NodeRef, line?: InkLine) => pending.push({ target, from, line });
  const entryParent = (parent?: NodeRef, defer = true) => {
    if (parent?.kind !== "entry") return parent;
    const existing = implicitReplies.get(parent);
    if (existing) return existing;
    const reply = appendNode(root, "reply");
    implicitReplies.set(parent, reply);
    if (defer) queue(reply, parent);
    else connect(reply, parent);
    return reply;
  };
  const divert = (line: InkLine, from?: NodeRef, inline = false) => {
    const terminal = line.divert === "DONE" || line.divert === "END";
    const condition = !inline && (line.tags.has("condition") || line.tags.has("if"));
    if (terminal && condition) queue(appendNode(root, "entry"), entryParent(from), line);
    if (!terminal) pending.push({ from, line: inline ? { ...line, choice: false, tags: new Map() } : line });
  };

  const compile = (lines: InkLine[], parent?: NodeRef, name?: string, atStart = false) => {
    let previous = parent;
    let first: NodeRef | undefined;
    let stopped = false;
    for (const line of lines) {
      if (stopped) invalid(line, "Dialogue continues after a stop. Start another knot or choice.");
      if (atStart && !line.text && !line.choice) {
        writeScalarTags(root, line, "root");
        for (const [tag, field] of Object.entries(endScripts)) {
          const script = line.tags.get(tag);
          if (script) setField(root, field, DT.RESREF, readScript(script, line));
        }
      }
      if (line.choice) {
        if (previous?.kind !== "entry" && !(name && !first && !parent && line.tags.has("reply"))) {
          const entry = appendNode(root, "entry");
          if (!name || first) queue(entry, previous);
          previous = entry;
          first ??= entry;
        }
        if ((!line.text || line.tags.has("use_reply")) && line.divert && !line.children.length &&
            !["DONE", "END"].includes(line.divert)) {
          pending.push({ from: previous, line });
          continue;
        }
        const reply = appendNode(root, "reply");
        first ??= reply;
        fieldTags(reply, line);
        if (previous) queue(reply, previous, line);
        if (line.divert && line.children.length) invalid(line, "A choice with a divert cannot also have an indented body.");
        if (line.divert) divert(line, reply, true);
        else compile(line.children, reply);
      } else if (line.text) {
        const entry = appendNode(root, name && !first && line.tags.has("reply") ? "reply" : "entry");
        fieldTags(entry, line);
        if (!name || first) queue(entry, entryParent(previous), line);
        first ??= entry;
        previous = entry;
        if (line.divert && line.children.length) invalid(line, "A line with a divert cannot also have an indented body.");
        if (line.divert) {
          divert(line, entry, true);
          stopped = true;
        } else {
          // Indented choices still belong to this entry.
          compile(line.children, entry);
        }
      } else if (line.divert) {
        if (name && !first) {
          first = appendNode(root, "entry");
          previous = first;
        }
        if (line.children.length) invalid(line, "A divert cannot have an indented body.");
        divert(line, previous);
        stopped = (line.divert === "DONE" || line.divert === "END") && !line.tags.has("condition") && !line.tags.has("if");
      } else if (line.children.length) {
        invalid(line, "Expected dialogue before an indented body.");
      }
    }
    if (name && first) destinations.set(name, first);
  };

  // Start links are emitted before the knots so their order is stable.
  compile(preamble, undefined, undefined, true);
  for (const [name, lines] of knots) compile(lines, undefined, name);
  for (const { from, line, target: direct } of pending) {
    if (direct) {
      connect(direct, from, line);
      continue;
    }
    const target = destinations.get(line.divert);
    if (!target) invalid(line, `Unknown or empty knot "${line.divert}".`);
    if (target.kind === "reply") {
      if (from?.kind !== "entry" || !line.choice) invalid(line, "A reply knot requires a choice divert from an entry.");
      connect(target, from, line);
    } else if (line.tags.has("use_reply")) {
      invalid(line, "Expected a divert to a shared reply knot.");
    } else if (line.choice && from?.kind === "entry") {
      const reply = appendNode(root, "reply");
      connect(reply, from, line);
      connect(target, reply);
    } else {
      connect(target, entryParent(from, false), line);
    }
  }
  if (preamble.every(line => !line.text && !line.divert && !line.choice) && destinations.size) {
    const first = [...destinations.values()].find(node => node.kind === "entry");
    if (first?.kind === "entry") connect(first);
  }
  return gff;
}

function encoded(text: string) {
  return !text || text.trim() !== text || /[\r\n#"\[\]]|\/\/|\/\*|->|^[=*+]/.test(text) ? JSON.stringify(text) : text;
}

function pair(first: string, second: string, separator = " ") {
  return second ? `${first || "-"}${separator}${second}` : first;
}

export function exportDialogueText(root: KotOR.GFFStruct) {
  let needsConditionHandler = false;
  const condition = (link: KotOR.GFFStruct) => {
    const script = (field: string, negate: string) => {
      const ref = value(link, field);
      return ref && Number(value(link, negate)) ? `!${ref}` : ref;
    };
    const first = script("Active", "Not");
    const second = script("Active2", "Not2");
    const either = !!Number(value(link, "Logic"));
    const scripts = pair(first, second, either ? " || " : " && ");
    const inkCall = (ref: string) => {
      const negated = ref.startsWith("!");
      return `${negated ? "not " : ""}forge_condition(${JSON.stringify(negated ? ref.slice(1) : ref)})`;
    };
    const expression = [first, second].filter(Boolean).map(inkCall).join(either ? " or " : " and ");
    if (expression) needsConditionHandler = true;
    const tags = [...(scripts ? [`# @condition ${scripts}`] : []), ...scalarTags(link, "link")];
    return { expression, tags: tags.map(tag => ` ${tag}`).join("") };
  };
  const linkIndex = (kind: NodeKind, link: KotOR.GFFStruct) => {
    const index = Number(value(link, "Index"));
    if (!value(link, "Index") || !nodes(root, kind)[index]) throw new Error(`Invalid link to ${kind} ${index}.`);
    return index;
  };
  const lineText = (node: KotOR.GFFStruct, choice = false) => {
    const prose = encoded(nodeText(node));
    let text = choice ? `[${prose}]` : prose;
    for (const [tag, label, type] of nodeAliases) {
      const metadata = value(node, label);
      if (!metadata) continue;
      if (node.getFieldByLabel(label)?.getType() === type) text += ` # @${tag} ${encoded(metadata)}`;
    }
    for (const tag of scalarTags(node, "node")) text += ` ${tag}`;
    const action = pair(value(node, "Script"), value(node, "Script2"));
    return action ? `${text} # @action ${action}` : text;
  };
  const output = ["// Forge dialogue text"];
  for (const [tag, label] of Object.entries(endScripts)) {
    const script = value(root, label);
    if (script) output.push(`# @${tag} ${script}`);
  }
  output.push(...scalarTags(root, "root"));
  const entryBranches = (links: DialogueLink[], indent = "") => {
    if (!links.length) return [`${indent}-> DONE`];
    const arms = links.map(({ link }) => ({
      ...condition(link),
      target: `entry_${linkIndex("entry", link)}`,
    }));
    if (arms.length === 1 && !arms[0].expression) {
      return [`${indent}${arms[0].tags.trimStart()}${arms[0].tags ? " " : ""}-> ${arms[0].target}`];
    }
    const rows = [`${indent}{`];
    arms.forEach(({ expression, target, tags }, index) => {
      const test = expression || (index === arms.length - 1 ? "else" : "true");
      rows.push(`${indent}    - ${test}:`, `${indent}        ${tags.trimStart()}${tags ? " " : ""}-> ${target}`);
    });
    if (arms[arms.length - 1].expression) rows.push(`${indent}    - else:`, `${indent}        -> DONE`);
    rows.push(`${indent}}`);
    return rows;
  };
  output.push(...entryBranches(branches(root)));
  const replyCounts = new Map<number, number>();
  for (const node of nodes(root, "entry")) {
    for (const { link } of branches(root, { kind: "entry", node })) {
      const index = linkIndex("reply", link);
      replyCounts.set(index, (replyCounts.get(index) ?? 0) + 1);
    }
  }
  const replyBody = (node: KotOR.GFFStruct) => entryBranches(branches(root, { kind: "reply", node }), "    ");
  for (const [index, node] of nodes(root, "entry").entries()) {
    output.push("", `=== entry_${index} ===`, lineText(node));
    const choices = branches(root, { kind: "entry", node });
    for (const { link } of choices) {
      const replyIndex = linkIndex("reply", link);
      const reply = nodes(root, "reply")[replyIndex];
      const { expression, tags } = condition(link);
      const prefix = expression ? `+ { ${expression} } ` : "+ ";
      if (replyCounts.get(replyIndex) !== 1) {
        output.push(`${prefix}[${encoded(nodeText(reply))}]${tags} # @use_reply -> reply_${replyIndex}`);
      } else {
        output.push(`${prefix}${lineText(reply, true)}${tags}`, ...replyBody(reply));
      }
    }
    if (!choices.length) output.push("-> DONE");
  }
  for (const [index, node] of nodes(root, "reply").entries()) {
    if (replyCounts.get(index) === 1) continue;
    output.push("", `=== reply_${index} ===`, `${lineText(node)} # @reply`, ...replyBody(node));
  }
  if (needsConditionHandler) output.splice(1, 0, "EXTERNAL forge_condition(script)", "");
  return output.join("\n") + "\n";
}

export function importDialogueText(input: string, current?: KotOR.GFFObject) {
  const uncommented = stripComments(input);
  return /^\s*===\s+(entry|reply)\s+[\w-]+\s*===\s*$/m.test(uncommented)
    ? importLegacyDialogueText(input, current)
    : importInk(uncommented, current);
}
