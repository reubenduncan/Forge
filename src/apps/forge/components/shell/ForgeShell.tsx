import { ProjectSelector } from "./ProjectSelector";
import { ProjectFilesPanel } from "./panels/ProjectFilesPanel";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import React from "react";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/apps/forge/ui/resizable";
import { TooltipProvider } from "@/apps/forge/ui/tooltip";
import { ForgeMenuBar } from "@/apps/forge/components/shell/ForgeMenuBar";
import { ForgeStatusBar } from "@/apps/forge/components/shell/ForgeStatusBar";
import { SettingsDialog } from "@/apps/forge/components/shell/SettingsDialog";
import { FileTreePanel } from "@/apps/forge/components/shell/panels/FileTreePanel";
import { ScenePanel } from "@/apps/forge/components/shell/panels/ScenePanel";
import { InspectorPanel } from "@/apps/forge/components/shell/panels/InspectorPanel";
import forgeIcon from "@/assets/icons/icon.png";

/**
 * The Forge-first three-pane editor shell:
 *   left  = project and game file trees
 *   center = scene view and module hierarchy / play-test viewport
 *   right = inspector
 */
export const ForgeShell: React.FC = () => {
  const projectName = useForgeStore(state => state.projectName);
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full w-full flex-col bg-background text-foreground">
        {/* Top bar: brand + menu */}
        <header className="flex h-9 shrink-0 items-center gap-2 border-b border-border bg-panel px-2">
          <img src={forgeIcon} alt="Forge" className="h-5 w-5" />
          <span className="text-sm font-semibold">KotOR Forge</span>
          {projectName && <span className="text-xs text-muted-foreground truncate">{projectName}</span>}
          <div className="ml-1">
            <ForgeMenuBar />
          </div>
        </header>

        {/* Body: three-pane layout */}
        <div className="min-h-0 flex-1">
          <ResizablePanelGroup direction="horizontal">
            {/* Left dock: project files and game files */}
            <ResizablePanel defaultSize={20} minSize={12}>
              <ResizablePanelGroup direction="vertical">
                <ResizablePanel defaultSize={55} minSize={12}>
                  <ProjectFilesPanel />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize={45} minSize={12}>
                  <FileTreePanel />
                </ResizablePanel>
              </ResizablePanelGroup>
            </ResizablePanel>

            <ResizableHandle withHandle />

            {/* Center: scene / play-test */}
            <ResizablePanel defaultSize={56} minSize={30}>
              <ScenePanel />
            </ResizablePanel>

            <ResizableHandle withHandle />

            {/* Right: inspector */}
            <ResizablePanel defaultSize={24} minSize={14}>
              <InspectorPanel />
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>

        <ForgeStatusBar />
      </div>

      <SettingsDialog />
      <ProjectSelector />
    </TooltipProvider>
  );
};
