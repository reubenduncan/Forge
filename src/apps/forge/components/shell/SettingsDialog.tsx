import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/apps/forge/ui/dialog";
import { Label } from "@/apps/forge/ui/label";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

/**
 * Settings dialog shell. Phase 3 wires real game-directory pickers (Electron
 * dialog / browser showDirectoryPicker) and persists the KotOR/TSL version.
 */
export const SettingsDialog: React.FC = () => {
  const settingsOpen = useForgeStore((s) => s.settingsOpen);
  const setSettingsOpen = useForgeStore((s) => s.setSettingsOpen);
  const gameDir = useForgeStore((s) => s.gameDir);
  const gameKey = useForgeStore((s) => s.gameKey);

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure the game directory and version used by Forge.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Game Directory</Label>
            <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
              {gameDir || "Not set"}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Game Version</Label>
            <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
              {gameKey === "tsl" ? "KotOR II — The Sith Lords (TSL)" : "KotOR"}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
