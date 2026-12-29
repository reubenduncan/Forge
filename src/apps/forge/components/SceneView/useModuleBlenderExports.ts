import { useEffect } from "react";
import { showToast } from "@/apps/common/notifications/toast";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { ProjectSession } from "@/apps/forge/project/projectData";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { applyModuleBlenderExports } from "@/apps/forge/module/moduleBlender";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export function useModuleBlenderExports(projectPath: string | null, modulePath?: string) {
  useEffect(() => {
    if (!projectPath || !modulePath || !window.electron?.openForgeRoomInBlender) return;
    let stopped = false;
    let working = false;
    let reported = "";
    const check = async () => {
      const project = ProjectSession.current;
      const session = ModuleSession.current;
      const state = useForgeStore.getState();
      if (stopped || working || !session?.payload.projectModule || project?.target.type !== "electron" ||
          state.projectBusy || state.playMode || getSceneController().module?.area?.git !== session.payload.git) return;
      working = true;
      try {
        const count = await applyModuleBlenderExports(project, session);
        if (count && !stopped) showToast(`Reloaded ${count} Blender room${count === 1 ? "" : "s"}.`, { kind: "success" });
        reported = "";
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!stopped && reported !== message) showToast(message, { kind: "error" });
        reported = message;
      } finally {
        working = false;
      }
    };
    const interval = window.setInterval((): void => { void check(); }, 1000);
    return (): void => { stopped = true; window.clearInterval(interval); };
  }, [projectPath, modulePath]);
}
