import { Vector3 } from "three";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { connectRoomWalkmeshes } from "./roomConnections";

function makeRoom(name: string, position: number, bakedAt: number, reverse: boolean, transition: number, original?: string) {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  const points = [new Vector3(bakedAt, 0, 0), new Vector3(bakedAt, 1, 0)];
  if (reverse) points.reverse();
  points.forEach((point, i) => {
    view.setFloat32(8 + 12 * i, point.x, true);
    view.setFloat32(12 + 12 * i, point.y, true);
  });
  view.setInt32(4, transition, true);
  return {
    roomName: name,
    layoutName: original,
    position: new Vector3(position, 0, 0),
    walkmeshOrigin: new Vector3(bakedAt, 0, 0),
    walkmeshSource: bytes,
    walkmesh: {
      header: { edgesCount: 1, offsetToEdges: 0, verticesCount: 2, offsetToVertices: 8, aabbCount: 0, facesCount: 0 },
      _vertices: points,
      edges: new Map([[0, { face: { walk: true }, vertIdx1: 0, vertIdx2: 1 }]]),
    },
  } as unknown as ForgeRoom;
}

test("a newly positioned room gets reciprocal transitions and translated baked WOK vertices", () => {
  const first = makeRoom("first", 12, 12, false, -1, "first");
  const second = makeRoom("new_room", 12, 50, true, -1);
  const original = [{ name: "first", position: first.position }];
  const result = connectRoomWalkmeshes([first, second], original, [
    ...original,
    { name: "new_room", position: second.position },
  ]);
  const left = new DataView(result.get("first").buffer);
  const right = new DataView(result.get("new_room").buffer);
  expect(left.getInt32(4, true)).toBe(1);
  expect(right.getInt32(4, true)).toBe(0);
  expect(right.getFloat32(8, true)).toBe(12);
  expect(new DataView(second.walkmeshSource.buffer).getFloat32(8, true)).toBe(50);
});

test("removing a room clears links to it and remaps links to surviving rooms", () => {
  const original = ["first", "removed", "third"].map(name => ({ name, position: new Vector3() }));
  const first = makeRoom("first", 0, 0, false, 2, "first");
  const third = makeRoom("third", 0, 0, true, 1, "third");
  const result = connectRoomWalkmeshes([first, third], original, [original[0], original[2]]);
  expect(new DataView(result.get("first").buffer).getInt32(4, true)).toBe(1);
  expect(new DataView(result.get("third").buffer).getInt32(4, true)).toBe(-1);
});
