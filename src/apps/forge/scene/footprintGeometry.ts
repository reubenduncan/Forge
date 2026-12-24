import { Vector2, Vector3, Vector4, type Camera } from "three";
import * as KotOR from "@/KotOR";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import type { ForgeArea } from "@/apps/forge/module-editor/ForgeArea";
import type { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import type { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export type EditableFootprint = ForgeTrigger | ForgeEncounter;

export function findFootprint(area: ForgeArea | undefined, uuid: string): EditableFootprint | undefined {
  return area?.triggers.find(object => object.uuid === uuid) ?? area?.encounters.find(object => object.uuid === uuid);
}

function editPoints(footprint: EditableFootprint, before: Vector3[], after: Vector3[], label: string, vertex: number) {
  const session = ModuleSession.current;
  const store = useForgeStore.getState();
  if (!session || store.playMode || store.projectBusy || !footprint.sourceStruct ||
      session.payload.git !== footprint.area?.git) return;
  const apply = (points: Vector3[], selected: number) => {
    footprint.vertices = points.map(point => point.clone());
    const source = footprint.sourceStruct;
    const geometry = source.getFieldByLabel("Geometry") ??
      source.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, "Geometry"));
    geometry.setChildStructs(footprint.getGITInstance().getFieldByLabel("Geometry").getChildStructs());
    if (footprint.vertexHelpers.length !== points.length && footprint.vertexHelpersGroup.visible) footprint.buildVertexHelpers();
    for (const [index, helper] of footprint.vertexHelpers.entries()) {
      if (points[index]) helper.position.copy(points[index]);
    }
    footprint.buildGeometry();
    footprint.updateBoundingBox();
    const state = useForgeStore.getState();
    if (state.footprintGeometryEdit?.uuid === footprint.uuid) {
      state.setFootprintGeometryEdit({ uuid: footprint.uuid, vertex: selected });
    }
  };
  const previousSelection = store.footprintGeometryEdit?.vertex ?? -1;
  apply(after, vertex);
  session.history.record({
    label: `${label} · ${footprint.getEditorName()}`,
    undo: () => apply(before, previousSelection),
    redo: () => apply(after, vertex),
  });
}

export function moveFootprintVertex(footprint: EditableFootprint, index: number, position: Vector3) {
  const previous = footprint.vertices[index];
  if (!previous || previous.equals(position) || !position.toArray().every(Number.isFinite)) return;
  const before = footprint.vertices.slice();
  const after = before.slice();
  after[index] = position;
  editPoints(footprint, before, after, `Move vertex ${index + 1}`, index);
}

export function beginFootprintVertexDrag(footprint: EditableFootprint, index: number) {
  const session = ModuleSession.current;
  const before = footprint.vertices.map(point => point.clone());
  return () => {
    const helper = footprint.vertexHelpers[index];
    if (session !== ModuleSession.current || !helper || !before[index] || before[index].equals(helper.position)) return;
    const after = before.slice();
    after[index] = helper.position.clone();
    editPoints(footprint, before, after, `Move vertex ${index + 1}`, index);
  };
}

export function insertFootprintVertex(footprint: EditableFootprint, edge: number, position?: Vector3) {
  const before = footprint.vertices.slice();
  const after = before.slice();
  if (edge < 0 || edge >= before.length) return;
  const index = edge + 1;
  after.splice(index, 0, position ?? before[edge].clone().lerp(before[index % before.length], 0.5));
  editPoints(footprint, before, after, `Add vertex ${index + 1}`, index);
}

export function removeFootprintVertex(footprint: EditableFootprint, index: number) {
  const before = footprint.vertices.slice();
  if (before.length <= 3 || index < 0 || index >= before.length) return;
  const after = before.slice();
  after.splice(index, 1);
  editPoints(footprint, before, after, `Remove vertex ${index + 1}`, Math.min(index, after.length - 1));
}

/** Pick in screen space so the hit radius stays usable at different zoom levels. */
export function pickFootprintGeometry(footprint: EditableFootprint, camera: Camera, bounds: DOMRect, x: number, y: number) {
  camera.updateMatrixWorld();
  footprint.container.updateWorldMatrix(true, false);
  const click = new Vector2(x - bounds.left, y - bounds.top);
  const projected = footprint.vertices.map(point => {
    const world = footprint.container.localToWorld(point.clone());
    const clip = new Vector4(world.x, world.y, world.z, 1)
      .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    return { w: clip.w, visible: clip.w > 0 && Math.abs(clip.z) <= clip.w,
      pixel: new Vector2((1 + clip.x / clip.w) * bounds.width / 2, (1 - clip.y / clip.w) * bounds.height / 2) };
  });
  let vertex = -1;
  let distance = 10 ** 2;
  for (const [index, point] of projected.entries()) {
    const d = point.pixel.distanceToSquared(click);
    if (point.visible && d < distance) { distance = d; vertex = index; }
  }
  if (vertex >= 0) return { vertex };
  let hit: { edge: number; position: Vector3 } | undefined;
  distance = 9 ** 2;
  for (const [edge, start] of projected.entries()) {
    const next = (edge + 1) % projected.length;
    const end = projected[next];
    if (!start.visible || !end.visible) continue;
    const delta = end.pixel.clone().sub(start.pixel);
    const length = delta.lengthSq();
    if (!length) continue;
    const t = click.clone().sub(start.pixel).dot(delta) / length;
    if (t <= 0 || t >= 1) continue;
    const d = start.pixel.clone().addScaledVector(delta, t).distanceToSquared(click);
    if (d >= distance) continue;
    distance = d;
    // Undo perspective interpolation to land on the 3D edge at the cursor.
    const ratio = t * start.w / ((1 - t) * end.w + t * start.w);
    hit = { edge, position: footprint.vertices[edge].clone().lerp(footprint.vertices[next], ratio) };
  }
  return hit;
}
