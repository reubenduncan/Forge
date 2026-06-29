import { ModuleLoader } from "@/apps/forge/module/ModuleLoader";
import { MockModuleLoader } from "@/apps/forge/module/MockModuleLoader";
import { isPreviewMode } from "@/apps/forge/fs/provider";

let loader: ModuleLoader | null = null;

/** Returns the active module loader (mock in preview, real otherwise). */
export function getModuleLoader(): ModuleLoader {
  if (!loader) {
    if (isPreviewMode()) {
      loader = new MockModuleLoader();
    } else {
      // Lazy require so the engine-importing real loader isn't pulled in preview.
      const { RealModuleLoader } = require("@/apps/forge/module/RealModuleLoader");
      loader = new RealModuleLoader();
    }
  }
  return loader;
}
