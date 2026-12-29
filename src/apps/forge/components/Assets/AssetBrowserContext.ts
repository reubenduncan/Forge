import { readInterfaceSetting, writeInterfaceSetting } from "@/apps/forge/settings/interfaceSettings";
import { createContext, useContext, useState } from "react";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import type { FsEntry } from "@/apps/forge/fs/fileTree";
import type { IndexedResource } from "@/apps/forge/project/projectData";

export type GameAsset = FsEntry | ArchiveEntry;
export type AssetChoice =
  | { source: "project"; resref: string; resource: IndexedResource }
  | { source: "game"; resref: string; resource: GameAsset };

interface AssetBrowserOptions {
  onPick?: (choice: AssetChoice) => void;
  canPickProject?: (asset: IndexedResource) => boolean;
  canPickGame?: (asset: GameAsset) => boolean;
  gamePaths?: ReadonlySet<string>;
  projectPaths?: ReadonlySet<string>;
  expandGame?: boolean;
  expandProject?: boolean;
  disabled?: boolean;
  currentResref?: string;
}

export const AssetBrowserContext = createContext<AssetBrowserOptions>({});
export const useAssetBrowser = () => useContext(AssetBrowserContext);

export function gameAssetResref(asset: GameAsset) {
  return ("resRef" in asset ? asset.resRef : asset.name.replace(/\.[^.]+$/, "")).toLowerCase();
}

export function useAssetBranch(initial: boolean, expand?: boolean, preference?: string) {
  const [open, setOpen] = useState(() => {
    const saved = preference && readInterfaceSetting(preference);
    return typeof saved === "boolean" ? saved : initial;
  });
  const [collapsedInSearch, setCollapsedInSearch] = useState(false);
  const expanded = expand ? !collapsedInSearch : open;
  return [expanded, () => {
    if (expand) setCollapsedInSearch(value => !value);
    else {
      if (preference) writeInterfaceSetting(preference, !open);
      setOpen(!open);
    }
  }, setOpen] as const;
}
