import React from "react";
import { SceneView } from "@/apps/forge/components/SceneView/SceneView";

/**
 * Center viewport. Hosts the 3D scene/module editor (and, in play mode, the
 * live engine viewport — Phase 7).
 */
export const ScenePanel: React.FC = () => {
  return <SceneView />;
};
