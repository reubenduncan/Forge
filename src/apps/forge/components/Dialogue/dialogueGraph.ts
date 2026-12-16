import * as KotOR from "@/KotOR";

export type NodeKind = "entry" | "reply";
export type NodeRef = { kind: NodeKind; node: KotOR.GFFStruct };
export type DialogueLink = { kind: NodeKind; link: KotOR.GFFStruct; owner: KotOR.GFFField; parent?: NodeRef };

const DT = KotOR.GFFDataType;

export function opposite(kind: NodeKind): NodeKind {
  return kind === "entry" ? "reply" : "entry";
}

export function nodes(root: KotOR.GFFStruct, kind: NodeKind) {
  return root.getFieldByLabel(kind === "entry" ? "EntryList" : "ReplyList")?.getChildStructs() ?? [];
}

export function branches(root: KotOR.GFFStruct, parent?: NodeRef): DialogueLink[] {
  const owner = branchField(root, parent);
  const kind = parent ? opposite(parent.kind) : "entry";
  return owner?.getChildStructs().map(link => ({ kind, link, owner, parent })) ?? [];
}

function branchField(root: KotOR.GFFStruct, parent?: NodeRef, create = false) {
  const label = !parent ? "StartingList" : parent.kind === "entry" ? "RepliesList" : "EntriesList";
  const struct = parent?.node ?? root;
  return struct.getFieldByLabel(label) ?? (create ? struct.addField(new KotOR.GFFField(DT.LIST, label)) : undefined);
}

export function setField(struct: KotOR.GFFStruct, label: string, type: number, value: string | number) {
  const field = struct.getFieldByLabel(label) ?? struct.addField(new KotOR.GFFField(type, label));
  field.setValue(value);
}

export function addLink(root: KotOR.GFFStruct, target: NodeRef, parent?: NodeRef): DialogueLink {
  const owner = branchField(root, parent, true);
  const link = new KotOR.GFFStruct(0);
  setField(link, "Index", DT.DWORD, nodes(root, target.kind).indexOf(target.node));
  setField(link, "Active", DT.RESREF, "");
  if (parent) setField(link, "IsChild", DT.BYTE, 0);
  owner.addChildStruct(link);
  return { kind: target.kind, link, owner, parent };
}

export function shiftLink(incoming: DialogueLink, delta: number) {
  const list = incoming.owner.getChildStructs();
  const from = list.indexOf(incoming.link);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return false;
  list.splice(from, 1);
  list.splice(to, 0, incoming.link);
  return true;
}

export function canMoveBranch(root: KotOR.GFFStruct, target: NodeRef, incoming?: DialogueLink, parent?: NodeRef) {
  if (target.kind !== (parent ? opposite(parent.kind) : "entry")) return false;
  if (!parent || (incoming && branchField(root, parent) === incoming.owner)) return true;
  const queue = [target];
  const visited = new Set<KotOR.GFFStruct>();
  while (queue.length) {
    const next = queue.pop();
    if (next.node === parent.node) return false;
    if (visited.has(next.node)) continue;
    visited.add(next.node);
    for (const { kind, link } of branches(root, next)) {
      const child = nodes(root, kind)[Number(link.getFieldByLabel("Index")?.getValue())];
      if (child) queue.push({ kind, node: child });
    }
  }
  return true;
}

export function moveBranch(root: KotOR.GFFStruct, target: NodeRef, incoming?: DialogueLink,
  parent?: NodeRef, sibling?: KotOR.GFFStruct, after = false): DialogueLink | undefined {
  if (sibling && sibling === incoming?.link) return undefined;
  if (!canMoveBranch(root, target, incoming, parent)) return undefined;
  const owner = branchField(root, parent, true);
  const link = incoming?.link ?? addLink(root, target, parent).link;
  const previous = incoming?.owner ?? owner;
  const rows = owner.getChildStructs();
  if (sibling && !rows.includes(sibling)) return undefined;
  if (previous === owner) {
    const from = rows.indexOf(link);
    const boundary = sibling ? rows.indexOf(sibling) + Number(after) : rows.length;
    if (incoming && (from === boundary || from + 1 === boundary)) return undefined;
  }
  previous.removeChildStruct(link);
  const to = sibling ? rows.indexOf(sibling) + Number(after) : rows.length;
  rows.splice(to, 0, link);
  return { kind: target.kind, link, owner, parent };
}

export function appendNode(root: KotOR.GFFStruct, kind: NodeKind): NodeRef {
  const label = kind === "entry" ? "EntryList" : "ReplyList";
  const list = root.getFieldByLabel(label) ?? root.addField(new KotOR.GFFField(DT.LIST, label));
  const node = new KotOR.GFFStruct(0);
  node.addField(new KotOR.GFFField(DT.CEXOLOCSTRING, "Text"));
  node.addField(new KotOR.GFFField(DT.LIST, "AnimList"));
  node.addField(new KotOR.GFFField(DT.LIST, kind === "entry" ? "RepliesList" : "EntriesList"));
  setField(node, "Delay", DT.DWORD, 0xffffffff);
  setField(node, "PlotIndex", DT.INT, -1);
  const target = { kind, node };
  list.addChildStruct(node);
  return target;
}

export function addNode(root: KotOR.GFFStruct, parent?: NodeRef) {
  const target = appendNode(root, parent ? opposite(parent.kind) : "entry");
  return { ...target, incoming: addLink(root, target, parent) };
}

export function deleteNode(root: KotOR.GFFStruct, target: NodeRef) {
  const list = nodes(root, target.kind);
  const index = list.indexOf(target.node);
  if (index < 0) return;
  const sourceKind = opposite(target.kind);
  const links = nodes(root, sourceKind).flatMap(node => branches(root, { kind: sourceKind, node }));
  if (target.kind === "entry") links.push(...branches(root));
  for (const { link, owner } of links) {
    const field = link.getFieldByLabel("Index");
    const value = field?.getValue();
    if (value === index) owner.removeChildStruct(link);
    else if (value > index) field.setValue(value - 1);
  }
  list.splice(index, 1);
}

export function nodeText(node: KotOR.GFFStruct) {
  const text = node.getFieldByLabel("Text")?.getCExoLocString();
  if (!text) return "";
  return text.getString()?.str ?? KotOR.TLKManager.GetStringById(text.getRESREF())?.Value ?? "";
}
