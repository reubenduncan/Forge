import { expect, it, jest } from "@jest/globals";

jest.mock("@/utility/GameFileSystem", () => ({ GameFileSystem: {} }));
jest.mock("@/managers/TLKManager", () => ({ TLKManager: { TLKStrings: [] as unknown[] } }));

import { GFFObject } from "@/resource/GFFObject";
import { readPathGraph, removePathPoint, setPathLink, writePathGraph } from "./pathGraph";

it("writes native PTH offsets and preserves directed links through a binary round trip", () => {
  const graph = [
    { x: 1.25, y: 2, z: 4, connections: [1, 2] },
    { x: -3, y: 4.5, connections: [] },
    { x: 6, y: 7, connections: [1] },
  ];
  const decoded = new GFFObject(writePathGraph(graph).getExportBuffer());
  expect(decoded.FileType).toBe("PTH ");
  const points = decoded.RootNode.getFieldByLabel("Path_Points").getChildStructs();
  expect(points.map(node => node.getFieldByLabel("First_Conection").getValue())).toEqual([0, 2, 2]);
  expect(readPathGraph(decoded)).toEqual(graph.map(({ x, y, connections }) => ({ x, y, connections })));
});

it("creates reciprocal links and remaps remaining destinations when removing a point", () => {
  const graph = [0, 1, 2].map(x => ({ x, y: 0, connections: [] as number[] }));
  const linked = setPathLink(setPathLink(graph, 0, 2, true), 1, 2, true);
  expect(linked.map(point => point.connections)).toEqual([[2], [2], [0, 1]]);
  const trimmed = removePathPoint(linked, 1);
  expect(trimmed.map(point => point.connections)).toEqual([[1], [0]]);
  expect(setPathLink(trimmed, 0, 1, false).map(point => point.connections)).toEqual([[], []]);
});
