import { GFFObject } from "@/resource/GFFObject";
import { GFFStruct } from "@/resource/GFFStruct";
import { GFFField } from "@/resource/GFFField";
import { GFFDataType as Type } from "@/enums/resource/GFFDataType";

export interface AreaPathPoint {
  x: number;
  y: number;
  /** Preview height from the walkmesh. PTH stores XY only. */
  z?: number;
  connections: number[];
}

export function readPathGraph(pth?: GFFObject): AreaPathPoint[] {
  const points = pth?.RootNode.getFieldByLabel("Path_Points")?.getChildStructs() ?? [];
  const links = pth?.RootNode.getFieldByLabel("Path_Conections")?.getChildStructs() ?? [];
  const value = (node: GFFStruct, field: string) => Number(node.getFieldByLabel(field)?.getValue());
  return points.map((point, index) => {
    const first = value(point, "First_Conection");
    const count = value(point, "Conections");
    const destinations = Number.isInteger(first) && first >= 0 && Number.isInteger(count) && count > 0
      ? links.slice(first, first + count).map(link => value(link, "Destination")) : [];
    return {
      x: value(point, "X"), y: value(point, "Y"),
      connections: [...new Set(destinations.filter(target =>
        Number.isInteger(target) && target >= 0 && target < points.length && target !== index))],
    };
  });
}

export function writePathGraph(points: readonly AreaPathPoint[]) {
  const pth = new GFFObject();
  pth.FileType = "PTH ";
  const links = pth.RootNode.addField(new GFFField(Type.LIST, "Path_Conections"));
  const nodes = pth.RootNode.addField(new GFFField(Type.LIST, "Path_Points"));
  let first = 0;
  for (const point of points) {
    const node = new GFFStruct(2);
    node.addField(new GFFField(Type.DWORD, "First_Conection", first));
    node.addField(new GFFField(Type.DWORD, "Conections", point.connections.length));
    node.addField(new GFFField(Type.FLOAT, "X", point.x));
    node.addField(new GFFField(Type.FLOAT, "Y", point.y));
    nodes.addChildStruct(node);
    for (const destination of point.connections) {
      const link = new GFFStruct(3);
      link.addField(new GFFField(Type.DWORD, "Destination", destination));
      links.addChildStruct(link);
      first++;
    }
  }
  return pth;
}

export function removePathPoint(points: readonly AreaPathPoint[], index: number) {
  return points.filter((_, i) => i !== index).map(point => ({
    ...point,
    connections: point.connections.filter(target => target !== index).map(target => target > index ? target - 1 : target),
  }));
}

export function setPathLink(points: readonly AreaPathPoint[], a: number, b: number, connected: boolean) {
  return points.map((point, index) => {
    if (index !== a && index !== b) return point;
    const target = index === a ? b : a;
    const connections = point.connections.filter(destination => destination !== target);
    if (connected) connections.push(target);
    return { ...point, connections };
  });
}
