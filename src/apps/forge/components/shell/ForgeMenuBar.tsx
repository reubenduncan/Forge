import type { RecentForgeProject } from "@/electron/recentProjectTypes";
import { showToast } from "@/apps/common/notifications/toast";
import { openProjectDirectory, chooseProject, newProjectModule, importProjectModule, saveProjectScene, buildProject } from "@/apps/forge/project/projectWorkflow";
import { compileSceneScripts } from "@/apps/forge/module/compileSceneScripts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/apps/forge/ui/dialog";
import { useSceneHistory } from "@/apps/forge/scene/useSceneHistory";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { isPreviewMode } from "@/apps/forge/fs/provider";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import React from "react";
import {
  Menubar,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubTrigger,
  MenubarSubContent,
} from "@/apps/forge/ui/menubar";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import * as KotOR from "@/apps/forge/KotOR";

/**
 * Top application menu bar. Wires a curated set of actions to the existing
 * ForgeState/engine glue. Heavier menus (audio, recent files) will be ported
 * from MenuTopState in later phases.
 */
export const ForgeMenuBar: React.FC = () => {
  const { history, labels, cursor } = useSceneHistory();
  const moduleData = useForgeStore((s) => s.moduleData);
  const playMode = useForgeStore((s) => s.playMode);
  const [newModuleOpen, setNewModuleOpen] = React.useState(false);
  const [newModuleName, setNewModuleName] = React.useState("new_module");
  const [newModuleError, setNewModuleError] = React.useState("");
  const [exporting, setExporting] = React.useState(false);
  const [compiling, setCompiling] = React.useState(false);
  const [compileResult, setCompileResult] = React.useState<Awaited<ReturnType<typeof compileSceneScripts>>>();
  const compileScripts = async () => {
    setCompiling(true);
    try {
      setCompileResult(await compileSceneScripts());
    } catch (error) {
      showToast(error, { kind: "error" });
    } finally {
      setCompiling(false);
    }
  };
  const projectPath = useForgeStore(state => state.projectPath);
  const projectBusy = useForgeStore(state => state.projectBusy);
  const run = async (action: () => Promise<unknown>, message?: string) => {
    setExporting(true);
    try {
      const result = await action();
      if (message && result !== false) showToast(message, { kind: "success" });
    } catch (error) {
      showToast(error, { kind: "error" });
    } finally {
      setExporting(false);
    }
  };
  const openSceneFolder = async () => {
    const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Import Scene Folder" });
    if (!directory?.path && !directory?.handle) return;
    const name = directory.handle?.name ?? directory.path.split(/[\\/]/).filter(Boolean).pop();
    await importProjectModule({ path: directory.path, name, container: "folder", directoryHandle: directory.handle as FileSystemDirectoryHandle });
  };
  const disabled = !projectPath || playMode || exporting || compiling || projectBusy || isPreviewMode();
  const exportDisabled = disabled || !moduleData?.gitResref;
  React.useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (ModuleSession.current?.dirty || useForgeStore.getState().projectBusy) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);
  const setSettingsOpen = useForgeStore((s) => s.setSettingsOpen);

  const isElectron =
    KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;

  const game = useForgeStore(state => state.gameKey);
  const [recentProjects, setRecentProjects] = React.useState<RecentForgeProject[]>([]);
  const refreshRecentProjects = () => {
    if (isElectron) void window.electron.getRecentForgeProjects()
      .then(setRecentProjects).catch(error => showToast(error, { kind: "error" }));
  };

  return (<>
    <Menubar className="border-none bg-transparent px-1" onValueChange={value => { if (value === "file") refreshRecentProjects(); }}>
      <MenubarMenu value="file">
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem disabled={playMode || exporting || compiling || projectBusy || isPreviewMode()} onSelect={() => void run(chooseProject)}>
            Open Project…
          </MenubarItem>
          {isElectron && <MenubarSub>
            <MenubarSubTrigger disabled={playMode || exporting || compiling || projectBusy}>Open Recent</MenubarSubTrigger>
            <MenubarSubContent>
              {recentProjects.length ? recentProjects.map(project =>
                <MenubarItem key={project.path} title={project.path} onSelect={() => void run(() =>
                  project.game === game ? openProjectDirectory({ path: project.path }, true) :
                    window.electron.launchForge(project.path))}>
                  <span className="max-w-64 truncate">{project.name}</span>
                  <MenubarShortcut>{project.game === "tsl" ? "TSL" : "KotOR"}</MenubarShortcut>
                </MenubarItem>
              ) : <MenubarItem disabled>No recent projects</MenubarItem>}
            </MenubarSubContent>
          </MenubarSub>}
          <MenubarItem disabled={disabled} onSelect={() => {
            setNewModuleName("new_module");
            setNewModuleError("");
            setNewModuleOpen(true);
          }}>New Module…</MenubarItem>
          <MenubarItem disabled={disabled} onSelect={() => void run(openSceneFolder)}>Import Scene Folder…</MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void run(saveProjectScene, "Project module saved.")}>
            Save Module
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void compileScripts()}>
            {compiling ? "Compiling Scene Scripts…" : "Compile Scene Scripts"}
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void run(() => buildProject("mod"), "Module built in build/modules.")}>
            Build Module (.mod)
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void run(() => buildProject("rim"), "Module built in build/modules.")}>
            Build Module (.rim pair)
          </MenubarItem>
          <MenubarItem disabled={disabled} onSelect={() => void run(() => buildProject(undefined, true), "Project build complete.")}>
            Build Project
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onSelect={() => setSettingsOpen(true)}>
            Settings&hellip;
            <MenubarShortcut>⌘,</MenubarShortcut>
          </MenubarItem>
          {isElectron && (
            <>
              <MenubarSeparator />
              <MenubarItem onSelect={() => window.close()}>Exit</MenubarItem>
            </>
          )}
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem disabled={!cursor} onSelect={() => history?.undo()}>
            Undo{cursor ? ` ${labels[cursor - 1]}` : ""}
            <MenubarShortcut>Ctrl/⌘ Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={cursor === labels.length} onSelect={() => history?.redo()}>
            Redo{labels[cursor] ? ` ${labels[cursor]}` : ""}
            <MenubarShortcut>Ctrl/⌘ Shift Z</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Help</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => {
            const url = "https://github.com/reubenduncan/Forge";
            if (window.electron?.openExternal) {
              void window.electron.openExternal(url).catch(error => showToast(error, { kind: "error" }));
            } else {
              window.open(url, "_blank", "noopener,noreferrer");
            }
          }}>
            Forge on GitHub
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
    <Dialog open={newModuleOpen} onOpenChange={setNewModuleOpen}>
      <DialogContent>
        <DialogTitle>New Module</DialogTitle>
        <DialogDescription>Choose a unique KotOR module ResRef.</DialogDescription>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          try {
            await newProjectModule(newModuleName);
            setNewModuleOpen(false);
          } catch (reason) { setNewModuleError(String(reason)); }
        }}>
          <input autoFocus aria-label="Module ResRef" className="w-full rounded border border-border bg-background p-2 text-sm" value={newModuleName}
            onChange={event => setNewModuleName(event.target.value)} maxLength={16} />
          {newModuleError && <p role="alert" className="text-xs text-destructive">{newModuleError}</p>}
          <button type="submit" disabled={projectBusy} className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground">Create Module</button>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={!!compileResult} onOpenChange={open => { if (!open) setCompileResult(undefined); }}>
      {compileResult && <DialogContent>
        <DialogTitle>Scene Script Compilation</DialogTitle>
        <DialogDescription>
          {compileResult.compiled.length || compileResult.failed.length || compileResult.skipped.length
            ? `${compileResult.compiled.length} compiled, ${compileResult.failed.length} failed, ${compileResult.skipped.length} skipped.`
            : "The open scene contains no NSS files."}
          {!!compileResult.compiled.length && " Compiled NCS files will be included in scene saves and module builds."}
        </DialogDescription>
        <div className="max-h-[50vh] space-y-3 overflow-auto text-xs">
          {!!compileResult.compiled.length && <ul aria-label="Compiled scripts">
            {compileResult.compiled.map(name => <li className="font-mono" key={name}>{name}</li>)}
          </ul>}
          {!!compileResult.failed.length && <ul aria-label="Compilation errors" className="space-y-2">
            {compileResult.failed.map(({ name, messages }) => <li key={name} className="text-destructive">
              <div className="font-semibold">{name}</div>
              {messages.map((message, index) => <div key={index}>{message}</div>)}
            </li>)}
          </ul>}
          {!!compileResult.skipped.length && <details>
            <summary className="cursor-pointer">Include-only sources</summary>
            <ul>{compileResult.skipped.map(name => <li className="font-mono" key={name}>{name}</li>)}</ul>
          </details>}
        </div>
      </DialogContent>}
    </Dialog>
  </>);
};
