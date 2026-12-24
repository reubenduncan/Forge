import { useEffect } from "react";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import type { TabModuleEditorState } from "@/apps/forge/states/tabs/TabModuleEditorState";
import { TabModuleEditorControlMode } from "@/apps/forge/states/tabs/TabModuleEditorState";
import { findFootprint, insertFootprintVertex, pickFootprintGeometry, removeFootprintVertex } from "@/apps/forge/scene/footprintGeometry";

export function useFootprintGeometryViewport(controller: TabModuleEditorState, enabled: boolean) {
  const edit = useForgeStore(state => state.footprintGeometryEdit);
  const footprint = enabled && edit ? findFootprint(controller.module?.area, edit.uuid) : undefined;
  const renderer = controller.ui3DRenderer;

  useEffect(() => {
    if (!footprint) return;
    const previousMode = controller.controlMode;
    controller.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
    footprint.showVertexHelpers(true);
    renderer.sceneGeometryClick = event => {
      const state = useForgeStore.getState();
      if (state.footprintGeometryEdit?.uuid !== footprint.uuid) return false;
      if (state.projectBusy || renderer.transformControls.dragging || !renderer.currentCamera) return true;
      const hit = pickFootprintGeometry(footprint, renderer.currentCamera, renderer.canvas.getBoundingClientRect(), event.clientX, event.clientY);
      if (hit && "vertex" in hit) {
        if (event.button === 2) removeFootprintVertex(footprint, hit.vertex);
        else state.setFootprintGeometryEdit({ uuid: footprint.uuid, vertex: hit.vertex });
      } else if (event.button === 0 && hit && "edge" in hit) {
        insertFootprintVertex(footprint, hit.edge, hit.position);
      }
      return true;
    };
    return () => {
      renderer.sceneGeometryClick = undefined;
      footprint.showVertexHelpers(false);
      footprint.selectVertex(-1);
      const controls = renderer.transformControls;
      if (controls?.object?.userData.forgeGameObject === footprint) controls.detach();
      if (controller.selectedGameObject === footprint && footprint.container.parent && controls) {
        controls.attach(footprint.container);
        controls.size = 0.5;
        controller.setControlMode(previousMode);
      }
    };
  }, [controller, renderer, footprint]);

  useEffect(() => {
    if (!footprint || !edit) return;
    const attach = () => {
      const controls = renderer.transformControls;
      if (!controls) return;
      footprint.selectVertex(edit.vertex);
      const helper = footprint.vertexHelpers[edit.vertex];
      if (helper) {
        controls.setMode("translate");
        controls.showX = controls.showY = controls.showZ = true;
        controls.size = 0.35;
        controls.attach(helper);
      } else controls.detach();
    };
    attach();
    renderer.addEventListener("onCanvasAttached", attach);
    return () => renderer.removeEventListener("onCanvasAttached", attach);
  }, [footprint, edit, renderer]);

  return footprint;
}
