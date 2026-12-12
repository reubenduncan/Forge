import { TabModuleEditorState } from "@/apps/forge/states/tabs/TabModuleEditorState";

/**
 * Single shared scene controller for the center-pane viewport.
 *
 * We reuse `TabModuleEditorState` — it already owns the `UI3DRenderer`, the
 * editor ground grid, transform/selection tooling and object placement. Keeping
 * one instance preserves the renderer (and camera) across module switches.
 *
 * NOTE: this couples the new scene to the legacy module-editor state; Phase 8
 * may lift the renderer/tool logic out of the tab class, but reusing it now
 * avoids reimplementing selection/transform/placement.
 */
let controller: TabModuleEditorState | null = null;

export function getSceneController(): TabModuleEditorState {
  if (!controller) {
    controller = new TabModuleEditorState();
    controller.ui3DRenderer.enableSceneNavigation();
  }
  return controller;
}
