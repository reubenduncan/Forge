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
import { ModuleTreePanel } from "@/apps/forge/components/shell/panels/ModuleTreePanel";
import { ScenePanel } from "@/apps/forge/components/shell/panels/ScenePanel";
import { InspectorPanel } from "@/apps/forge/components/shell/panels/InspectorPanel";
import forgeIcon from "@/assets/icons/icon.png";

/**
 * The Forge-first three-pane editor shell:
 *   left  = module component tree + game file tree
 *   center = 3D scene / play-test viewport
 *   right = inspector
 */
export const ForgeShell: React.FC = () => {
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full w-full flex-col bg-background text-foreground">
        {/* Top bar: brand + menu */}
        <header className="flex h-9 shrink-0 items-center gap-2 border-b border-border bg-panel px-2">
          <img src={forgeIcon} alt="Forge" className="h-5 w-5" />
          <span className="text-sm font-semibold">KotOR Forge</span>
          <div className="ml-1">
            <ForgeMenuBar />
          </div>
        </header>

        {/* Body: three-pane layout */}
        <div className="min-h-0 flex-1">
          <ResizablePanelGroup direction="horizontal">
            {/* Left dock: module tree (top) + game file tree (bottom) */}
            <ResizablePanel defaultSize={20} minSize={12}>
              <ResizablePanelGroup direction="vertical">
                <ResizablePanel defaultSize={50} minSize={15}>
                  <ModuleTreePanel />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize={50} minSize={15}>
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
    </TooltipProvider>
  );
};
