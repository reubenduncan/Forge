import type { Vector3 } from "three";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";

interface LayoutRoom {
  name: string;
  position: Vector3;
}

interface Edge {
  room: number;
  offset: number;
  start: Vector3;
  end: Vector3;
  view: DataView;
}

export function translateWalkmesh(view: DataView, header: ForgeRoom["walkmesh"]["header"], delta: Vector3) {
  const shift = (offset: number) => {
    view.setFloat32(offset, view.getFloat32(offset, true) + delta.x, true);
    view.setFloat32(offset + 4, view.getFloat32(offset + 4, true) + delta.y, true);
    view.setFloat32(offset + 8, view.getFloat32(offset + 8, true) + delta.z, true);
  };
  for (let i = 0; i < header.verticesCount; i++) shift(header.offsetToVertices + i * 12);
  for (let i = 0; i < header.aabbCount; i++) {
    const offset = header.offsetToAABBs + i * 44;
    shift(offset);
    shift(offset + 12);
  }
  for (let i = 0; i < header.facesCount; i++) {
    const normal = header.offsetToNormalizedInvertedNormals + i * 12;
    const plane = header.offsetToFacePlanesCoefficien + i * 4;
    const dot = view.getFloat32(normal, true) * delta.x + view.getFloat32(normal + 4, true) * delta.y +
      view.getFloat32(normal + 8, true) * delta.z;
    view.setFloat32(plane, view.getFloat32(plane, true) - dot, true);
  }
}

// Odyssey stores a destination LYT room index in each WOK perimeter entry.
export function connectRoomWalkmeshes(rooms: ForgeRoom[], original: LayoutRoom[], layout: LayoutRoom[]) {
  const index = new Map(layout.map((room, i) => [room.name.toLowerCase(), i]));
  const sourceNames = new Map(rooms.map(room => [room.layoutName, room.roomName]));
  const moves = new Map(original.map(entry => {
    const name = entry.name.toLowerCase();
    const current = layout[index.get(sourceNames.get(name) ?? name)];
    return [name, current?.position.clone().sub(entry.position)];
  }));
  const changedGeometry = new Set(rooms.filter(room => room.editedGeometry).map(room => room.layoutName));
  const buffers = new Map<string, Uint8Array>();
  const openEdges: Edge[] = [];
  const changedRooms = new Set<string>();
  const tolerance = 0.01;
  const toleranceSquared = tolerance ** 2;

  for (const room of rooms) {
    if (!room.walkmesh || !room.walkmeshSource) continue;
    const roomIndex = index.get(room.roomName);
    if (roomIndex === undefined) continue;
    const buffer = room.walkmeshSource.slice();
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const { edgesCount, offsetToEdges } = room.walkmesh.header;
    buffers.set(room.roomName, buffer);
    const delta = room.position.clone().sub(room.walkmeshOrigin);
    if (delta.lengthSq() > 1e-12) {
      translateWalkmesh(view, room.walkmesh.header, delta);
      changedRooms.add(room.roomName);
    }
    const sourceMove = moves.get(room.layoutName);
    for (let i = 0; i < edgesCount; i++) {
      const offset = offsetToEdges + i * 8;
      const key = view.getUint32(offset, true);
      const previous = view.getInt32(offset + 4, true);
      const destination = original[previous]?.name.toLowerCase();
      const targetMove = moves.get(destination);
      let target = sourceMove && targetMove && sourceMove.distanceToSquared(targetMove) <= toleranceSquared &&
        !room.editedGeometry && !changedGeometry.has(destination)
        ? index.get(sourceNames.get(destination) ?? destination) ?? -1 : -1;
      if (target === roomIndex) target = -1;
      if (previous !== target) {
        changedRooms.add(room.roomName);
        view.setInt32(offset + 4, target, true);
      }
      if (target >= 0) continue;
      const edge = room.walkmesh.edges.get(key);
      if (!edge?.face?.walk || edge.vertIdx1 < 0 || edge.vertIdx2 < 0) continue;
      const start = room.walkmesh._vertices[edge.vertIdx1].clone().add(delta);
      const end = room.walkmesh._vertices[edge.vertIdx2].clone().add(delta);
      if (start.distanceToSquared(end) > toleranceSquared) {
        openEdges.push({ room: roomIndex, offset: offset + 4, start, end, view });
      }
    }
  }

  // Look up nearby endpoints, then require both endpoints to match in reverse order.
  const bucket = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const cell = (point: Vector3) => [point.x, point.y, point.z].map(value => Math.floor(value / tolerance));
  const buckets = new Map<string, Edge[]>();
  for (const edge of openEdges) {
    const [x, y, z] = cell(edge.start);
    const key = bucket(x, y, z);
    const entries = buckets.get(key) ?? [];
    entries.push(edge);
    buckets.set(key, entries);
  }
  const matches = new Map<Edge, Edge[]>();
  for (const edge of openEdges) {
    const result: Edge[] = [];
    const [x, y, z] = cell(edge.end);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const other of buckets.get(bucket(x + dx, y + dy, z + dz)) ?? []) {
            if (other.room !== edge.room && edge.start.distanceToSquared(other.end) <= toleranceSquared &&
              edge.end.distanceToSquared(other.start) <= toleranceSquared) result.push(other);
          }
        }
      }
    }
    matches.set(edge, result);
  }
  for (const [edge, choices] of matches) {
    const other = choices[0];
    if (choices.length !== 1 || matches.get(other)?.length !== 1) continue;
    edge.view.setInt32(edge.offset, other.room, true);
    changedRooms.add(layout[edge.room].name.toLowerCase());
  }
  return new Map([...buffers].filter(([name]) => changedRooms.has(name)));
}

export function nearestRoomSeam(room: ForgeRoom, neighbour: ForgeRoom) {
  if (!room.walkmesh || !neighbour.walkmesh) return undefined;
  const toleranceSquared = 0.01 ** 2;
  const available = (owner: ForgeRoom, partner: ForgeRoom) => [...owner.walkmesh.edges.values()].filter(edge => {
    if (!edge.exportable || !edge.face?.walk) return false;
    if (edge.transition < 0 || !owner.layoutName) return true;
    const destination = owner.area.layout?.rooms[edge.transition]?.name.toLowerCase();
    return destination === partner.layoutName ||
      !owner.area.rooms.some(candidate => candidate.layoutName === destination);
  });
  let best: { offset: Vector3; distance: number } | undefined;
  const neighbourEdges = available(neighbour, room);
  for (const edge of available(room, neighbour)) {
    const a = room.walkmesh._vertices[edge.vertIdx1];
    const b = room.walkmesh._vertices[edge.vertIdx2];
    if (!a || !b) continue;
    for (const other of neighbourEdges) {
      const c = neighbour.walkmesh._vertices[other.vertIdx1];
      const d = neighbour.walkmesh._vertices[other.vertIdx2];
      if (!c || !d) continue;
      const targetDelta = neighbour.position.clone().sub(neighbour.walkmeshOrigin);
      const sourceDelta = room.position.clone().sub(room.walkmeshOrigin);
      const offset = d.clone().add(targetDelta).sub(a).sub(sourceDelta);
      const otherEnd = b.clone().add(sourceDelta).add(offset);
      if (otherEnd.distanceToSquared(c.clone().add(targetDelta)) > toleranceSquared) continue;
      const distance = offset.lengthSq();
      if (!best || distance < best.distance) best = { offset, distance };
    }
  }
  return best?.offset;
}

export function preserveRoomTransitions(room: ForgeRoom, mesh: ForgeRoom["walkmesh"], bytes: Uint8Array) {
  const output = bytes.slice();
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const previous = [...(room.walkmesh?.edges.values() ?? [])].filter(edge => edge.exportable && edge.transition >= 0);
  const restored = new Set<typeof previous[number]>();
  const { edgesCount, offsetToEdges } = mesh.header;
  for (let i = 0; i < edgesCount; i++) {
    const offset = offsetToEdges + 8 * i;
    const edge = mesh.edges.get(view.getUint32(offset, true));
    const matched = edge?.face?.walk ? previous.find(source =>
      source.line.start.distanceToSquared(edge.line.start) <= 0.01 ** 2 &&
      source.line.end.distanceToSquared(edge.line.end) <= 0.01 ** 2
    ) : undefined;
    view.setInt32(offset + 4, matched?.transition ?? -1, true);
    if (matched) restored.add(matched);
  }
  return { output, allPreserved: previous.length === restored.size };
}
