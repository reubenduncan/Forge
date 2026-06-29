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
  const setSettingsOpen = useForgeStore((s) => s.setSettingsOpen);

  const isElectron =
    KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;

  return (
    <Menubar className="border-none bg-transparent px-1">
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => ForgeState.openFile()}>
            Open File&hellip;
          </MenubarItem>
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
          <MenubarItem disabled>Undo</MenubarItem>
          <MenubarItem disabled>Redo</MenubarItem>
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
