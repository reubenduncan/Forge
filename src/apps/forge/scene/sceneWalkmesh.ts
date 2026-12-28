import { Matrix4, Ray, Vector3 } from "three";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";

export function intersectWalkmesh(ray: Ray, rooms: readonly ForgeRoom[]) {
  const inverse = new Matrix4();
  const local = new Ray();
  const hit = new Vector3();
  let closest: Vector3 | undefined;
  let distance = Infinity;
  for (const room of rooms) {
    const mesh = room.walkmesh?.mesh;
    if (!mesh) continue;
    mesh.updateWorldMatrix(true, false);
    local.copy(ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
    for (const { triangle } of room.walkmesh.walkableFaces) {
      if (!local.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit)) continue;
      hit.applyMatrix4(mesh.matrixWorld);
      const candidate = ray.origin.distanceToSquared(hit);
      if (candidate >= distance) continue;
      distance = candidate;
      (closest ??= new Vector3()).copy(hit);
    }
  }
  return closest;
}
