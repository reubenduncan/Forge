import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Object3D, Points, PointsMaterial, Ray, Vector2, Vector3,
} from "three";
import { intersectWalkmesh } from "@/apps/forge/scene/sceneWalkmesh";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { type AreaPathPoint, readPathGraph, removePathPoint, setPathLink, writePathGraph } from "@/apps/forge/module/pathGraph";
import { useSceneHistory } from "@/apps/forge/scene/useSceneHistory";
import type { TabModuleEditorState } from "@/apps/forge/states/tabs/TabModuleEditorState";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export function usePathfindingViewport(controller: TabModuleEditorState, enabled: boolean) {
  const renderer = controller.ui3DRenderer;
  const session = ModuleSession.current;
  const area = controller.module?.area;
  const { labels, cursor } = useSceneHistory();
  const [tool, setTool] = useState<"add" | "link">("add");
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const pth = session?.payload.pth;
  const graph = useMemo(() => enabled ? session?.pathGraph ?? readPathGraph(pth) : [], [enabled, session, pth]);
  const nodes = useMemo(() => {
    if (!enabled || !area) return [];
    const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
    return graph.map(point => {
      ray.origin.set(point.x, point.y, point.z === undefined ? 10000 : point.z + 0.1);
      const hit = intersectWalkmesh(ray, area.rooms);
      return {
        onWalkmesh: !!hit,
        position: new Vector3(point.x, point.y, (hit?.z ?? point.z ?? 0) + 0.06),
      };
    });
  }, [enabled, area, graph, labels, cursor]);

  useEffect(() => {
    setSelected(null);
    setTool("add");
    setMessage("");
  }, [enabled, session]);

  const commit = useCallback((next: AreaPathPoint[], label: string) => {
    if (!session || session !== ModuleSession.current || useForgeStore.getState().projectBusy) return;
    const previousGraph = session.pathGraph;
    const previousPth = session.payload.pth;
    const nextPth = writePathGraph(next);
    const redo = () => {
      session.pathGraph = next;
      session.payload.pth = nextPth;
    };
    redo();
    session.history.record({
      label,
      redo,
      undo: () => {
        session.pathGraph = previousGraph;
        session.payload.pth = previousPth;
      },
    });
  }, [session]);

  const remove = (index: number) => {
    commit(removePathPoint(graph, index), "Remove path point");
    setSelected(null);
    setMessage("");
  };
  const selection = selected !== null && selected < nodes.length ? selected : null;

  useEffect(() => {
    if (!enabled || !area) return;
    const group = new Group();
    const positions = nodes.map(node => node.position.clone());
    const lines: Vector3[] = [];
    const drawn = new Set<string>();
    graph.forEach((point, index) => {
      for (const target of point.connections) {
        const key = index < target ? `${index}:${target}` : `${target}:${index}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        lines.push(positions[index], positions[target]);
      }
    });
    const links = new LineSegments(new BufferGeometry().setFromPoints(lines),
      new LineBasicMaterial({ color: 0x49dbff, depthTest: false, depthWrite: false }));
    const dots = new Points(new BufferGeometry().setFromPoints(positions),
      new PointsMaterial({ color: 0x49dbff, size: 8, sizeAttenuation: false, depthTest: false, depthWrite: false }));
    const highlight = new Points(new BufferGeometry().setFromPoints(selection === null ? [] : [positions[selection]]),
      new PointsMaterial({ color: 0xffcf53, size: 12, sizeAttenuation: false, depthTest: false, depthWrite: false }));
    links.renderOrder = 100;
    dots.renderOrder = 101;
    highlight.renderOrder = 102;
    group.add(links, dots, highlight);
    links.frustumCulled = dots.frustumCulled = highlight.frustumCulled = false;
    renderer.scene.add(group);

    const movable = tool === "add" && selection !== null;
    const handle = new Object3D();
    if (movable) {
      handle.position.copy(positions[selection]);
      group.add(handle);
    }
    const floorOffset = 0.06;
    const origin = handle.position.clone();
    const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
    let valid = false;
    let restoreControls: (() => void) | undefined;

    const change = () => {
      if (!movable || useForgeStore.getState().projectBusy) return;
      const position = positions[selection];
      const onWalkmesh = valid || nodes[selection].onWalkmesh;
      ray.origin.set(handle.position.x, handle.position.y, onWalkmesh ? position.z + 0.75 : 10000);
      const hit = intersectWalkmesh(ray, area.rooms);
      if (!hit || (onWalkmesh && Math.abs(hit.z + floorOffset - position.z) > 0.75)) {
        handle.position.copy(position);
        setMessage("Move the path point along a walkable surface.");
        return;
      }

      valid = true;
      setMessage("");
      position.copy(hit);
      position.z += floorOffset;
      handle.position.copy(position);

      const updateVertex = (geometry: BufferGeometry, index: number, vertex: Vector3) => {
        const attribute = geometry.getAttribute("position") as BufferAttribute;
        attribute.setXYZ(index, vertex.x, vertex.y, vertex.z);
        attribute.needsUpdate = true;
      };
      updateVertex(dots.geometry, selection, position);
      updateVertex(highlight.geometry, 0, position);
      lines.forEach((vertex, index) => {
        if (vertex === position) updateVertex(links.geometry, index, position);
      });
    };

    const finish = () => {
      if (!movable || !valid || handle.position.distanceToSquared(origin) < 1e-10) return;
      commit(graph.map((point, index) => index === selection ? {
        ...point, x: handle.position.x, y: handle.position.y, z: handle.position.z - floorOffset,
      } : point), "Move path point");
    };

    const attachControls = () => {
      restoreControls?.();
      const controls = renderer.transformControls;
      if (!controls) return;
      const { enabled: wasEnabled, object, mode, size, showX, showY, showZ, space } = controls;
      const previous = object === handle ? undefined : object;
      controls.enabled = movable;
      if (movable) {
        controls.setMode("translate");
        controls.setSpace("world");
        controls.showX = controls.showY = true;
        controls.showZ = false;
        controls.size = 0.45;
        controls.attach(handle);
        controls.addEventListener("objectChange", change);
        controls.addEventListener("mouseUp", finish);
      }
      restoreControls = () => {
        controls.removeEventListener("objectChange", change);
        controls.removeEventListener("mouseUp", finish);
        controls.enabled = wasEnabled;
        if (!movable) return;
        controls.setMode(mode);
        controls.setSpace(space);
        if (controls.object !== handle) return;
        if (controls.dragging) controls.dragging = false;
        controls.detach();
        controls.size = size;
        controls.showX = showX;
        controls.showY = showY;
        controls.showZ = showZ;
        if (previous?.parent) controls.attach(previous);
      };
    };
    attachControls();
    renderer.addEventListener("onCanvasAttached", attachControls);
    controller.addEventListener("onSelectionChanged", attachControls);

    return () => {
      renderer.removeEventListener("onCanvasAttached", attachControls);
      controller.removeEventListener("onSelectionChanged", attachControls);
      restoreControls?.();
      group.removeFromParent();
      for (const object of [links, dots, highlight]) {
        object.geometry.dispose();
        object.material.dispose();
      }
    };
  }, [enabled, area, graph, nodes, renderer, controller, selection, tool, commit]);

  useEffect(() => {
    if (!enabled || !area) return;
    const click = (event: MouseEvent) => {
      const camera = renderer.currentCamera;
      if (!camera || useForgeStore.getState().projectBusy) return true;
      const rect = renderer.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return true;

      camera.updateMatrixWorld();
      const projected = new Vector3();
      let index = -1;
      let distance = 10;
      nodes.forEach(({ position }, candidate) => {
        projected.copy(position).project(camera);
        if (projected.z < -1 || projected.z > 1) return;
        const pixels = Math.hypot(
          rect.left + (projected.x + 1) * rect.width / 2 - event.clientX,
          rect.top + (1 - projected.y) * rect.height / 2 - event.clientY,
        );
        if (pixels >= distance) return;
        distance = pixels;
        index = candidate;
      });
      if (event.button === 2) {
        if (index >= 0) remove(index);
        return true;
      }
      if (event.button !== 0) return true;
      setMessage("");
      if (index >= 0) {
        if (tool === "link" && selection !== null && selection !== index) {
          const connected = graph[selection].connections.includes(index) || graph[index].connections.includes(selection);
          if (!connected && (!nodes[selection].onWalkmesh || !nodes[index].onWalkmesh)) {
            setMessage("Both points must be on the walkmesh to create a connection.");
          } else {
            commit(setPathLink(graph, selection, index, !connected), connected ? "Disconnect path points" : "Connect path points");
            setSelected(null);
          }
        } else {
          setSelected(selection === index ? null : index);
        }
      } else if (tool === "add") {
        const pointer = new Vector2(
          (event.clientX - rect.left) / rect.width * 2 - 1,
          1 - (event.clientY - rect.top) / rect.height * 2,
        );
        const raycaster = renderer.raycaster;
        raycaster.setFromCamera(pointer, camera);
        const point = intersectWalkmesh(raycaster.ray, area.rooms);
        if (!point) {
          setMessage("Click a walkable surface to add a path point.");
        } else {
          commit([...graph, { x: point.x, y: point.y, z: point.z, connections: [] }], "Add path point");
          setSelected(graph.length);
        }
      } else {
        setSelected(null);
      }
      return true;
    };
    renderer.sceneGeometryClick = click;
    return () => {
      if (renderer.sceneGeometryClick === click) renderer.sceneGeometryClick = undefined;
    };
  });

  return {
    tool, setTool, selection,
    removeSelected: () => { if (selection !== null) remove(selection); },
    status: message || (tool === "add"
      ? selection === null ? "Click the walkmesh to add a point, or select an existing point."
        : "Drag the arrows or planar handle to move the point. Right-click a point to remove it."
      : selection === null ? "Select the first point." : "Select a second point to connect or disconnect them."),
  };
}
