import { useSceneHistory } from "@/apps/forge/scene/useSceneHistory";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { isPreviewMode } from "@/apps/forge/fs/provider";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { exportModule } from "@/apps/forge/module/moduleExport";
import React from "react";
import {
  Menubar,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarItem,
  MenubarSeparator,
  MenubarShortcut,
} from "@/apps/forge/ui/menubar";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { ForgeState } from "@/apps/forge/states/ForgeState";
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
  const [exporting, setExporting] = React.useState(false);
  const exportScene = async (format: "loose" | "mod" | "rim") => {
    setExporting(true);
    try {
      if (await exportModule(format)) window.alert(format === "loose" ? "Scene files saved." : "Module build complete.");
    } catch (error) {
      window.alert(String(error));
    } finally {
      setExporting(false);
    }
  };
  const openSceneFolder = async () => {
    if (ModuleSession.current?.dirty && !window.confirm("Open another module and discard unsaved scene edits?")) return;
    try {
      const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Open scene folder" });
      if (!directory.path) return;
      const name = directory.handle?.name ?? directory.path.split(/[\\/]/).filter(Boolean).pop();
      const store = useForgeStore.getState();
      store.setOpenModule({
        path: directory.path,
        name,
        container: "folder",
        directoryHandle: directory.handle as FileSystemDirectoryHandle | undefined,
      });
      store.setSelection({ kind: "module", id: directory.path, label: name });
    } catch (error) {
      window.alert(String(error));
    }
  };
  const exportDisabled = !moduleData?.gitResref || playMode || exporting;
  React.useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!ModuleSession.current?.dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);
  const setSettingsOpen = useForgeStore((s) => s.setSettingsOpen);

  const isElectron =
    KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;

  return (
    <Menubar className="border-none bg-transparent px-1">
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem disabled={playMode || exporting || isPreviewMode()} onSelect={() => {
            if (ModuleSession.current?.dirty && !window.confirm("Create a new scene and discard unsaved scene edits?")) return;
            const store = useForgeStore.getState();
            store.setOpenModule({ path: "new:untitled", name: "Untitled Scene", container: "new" });
            store.setSelection({ kind: "module", id: "module:untitled", label: "Untitled Scene" });
          }}>New Scene</MenubarItem>
          <MenubarItem onSelect={() => ForgeState.openFile()}>
            Open File&hellip;
          </MenubarItem>
          <MenubarItem disabled={playMode || exporting || isPreviewMode()} onSelect={() => void openSceneFolder()}>
            Open Scene Folder…
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void exportScene("loose")}>
            Save Scene Files…
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void exportScene("mod")}>
            Build Module (.mod)…
          </MenubarItem>
          <MenubarItem disabled={exportDisabled} onSelect={() => void exportScene("rim")}>
            Build Module (.rim pair)…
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
        <MenubarTrigger>View</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => setSettingsOpen(true)}>
            Game Directory &amp; Version&hellip;
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Help</MenubarTrigger>
        <MenubarContent>
          <MenubarItem
            onSelect={() =>
              window.open("https://github.com/KobaltBlu/KotOR.js", "_blank")
            }
          >
            KotOR.js on GitHub
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  );
};
