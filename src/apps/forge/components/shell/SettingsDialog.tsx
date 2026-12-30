import React, { useEffect, useState } from "react";
import { ApiKeyField } from "./ApiKeyField";
import { FolderOpen, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/apps/forge/ui/dialog";
import { Label } from "@/apps/forge/ui/label";
import { Button } from "@/apps/forge/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/apps/forge/ui/select";
import { useForgeStore, GameKey } from "@/apps/forge/store/forgeStore";
import {
  chooseGameDirectory,
  validateGameDirectory,
  applyGameVersion,
} from "@/apps/forge/settings/gameSettings";
import { saveElevenLabsKey, useElevenLabsConfigured } from "@/apps/forge/settings/elevenLabsSettings";
import { isPreviewMode } from "@/apps/forge/fs/provider";

let browserFalKey = "";

function saveBrowserFalKey(value: string) {
  browserFalKey = value.trim();
  return { configured: !!browserFalKey, persistent: false };
}

export const SettingsDialog: React.FC = () => {
  const settingsOpen = useForgeStore((s) => s.settingsOpen);
  const setSettingsOpen = useForgeStore((s) => s.setSettingsOpen);
  const gameDir = useForgeStore((s) => s.gameDir);
  const setGameDir = useForgeStore((s) => s.setGameDir);
  const gameKey = useForgeStore((s) => s.gameKey);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const preview = isPreviewMode();
  const elevenLabs = useElevenLabsConfigured();
  const [fal, setFal] = useState(!!browserFalKey);

  useEffect(() => {
    if (!settingsOpen || !window.electron?.falConfigured) return;
    void window.electron.falConfigured().then(setFal).catch(() => {});
  }, [settingsOpen]);

  async function saveFalKey(value: string) {
    if (window.electron && !window.electron.saveFalKey) {
      throw new Error("Restart the Forge desktop app to load fal key storage.");
    }
    try {
      const result = window.electron ? await window.electron.saveFalKey(value) : saveBrowserFalKey(value);
      setFal(result.configured);
      return result;
    } catch (error) {
      if (/No handler registered for .*forge-fal-save-key/.test(String(error))) {
        throw new Error("Save your work and quit Forge and its launcher, then restart the desktop app to load fal key storage.");
      }
      throw error;
    }
  }

  const onChooseDirectory = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const result = await chooseGameDirectory();
      if (!result.ok) {
        setStatus(null);
        return;
      }
      setGameDir(result.path || null);
      const valid = await validateGameDirectory();
      if (!valid) {
        setStatus("No chitin.key found in that folder — is it a game install?");
        return;
      }
      setStatus("Game directory updated. Reloading…");
      setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      console.error(e);
      setStatus("Failed to set the game directory.");
    } finally {
      setBusy(false);
    }
  };

  const onChangeVersion = (value: string) => {
    if (value === gameKey) return;
    applyGameVersion(value as GameKey);
  };

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent className="inset-0 m-auto h-fit max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-xl translate-x-0 translate-y-0 grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure the game installation and voice generation.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Game Directory</Label>
            <div className="flex items-center gap-2">
              <div title={gameDir ?? undefined} className="min-w-0 flex-1 truncate rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
                {gameDir || "Not set"}
              </div>
              <Button
                variant="outline"
                className="shrink-0"
                onClick={onChooseDirectory}
                disabled={busy || preview}
                title={preview ? "Disabled in UI preview mode" : undefined}
              >
                {busy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <FolderOpen />
                )}
                Choose…
              </Button>
            </div>
            {preview && (
              <p className="text-xs text-muted-foreground">
                Directory selection is disabled in UI preview mode.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>Game Version</Label>
            <Select value={gameKey} onValueChange={onChangeVersion} disabled={preview}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="kotor">Knights of the Old Republic</SelectItem>
                <SelectItem value="tsl">KotOR II — The Sith Lords (TSL)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Switching versions reloads Forge with that game's profile.
            </p>
          </div>

          <ApiKeyField id="elevenlabs-key" label="ElevenLabs API Key" configured={elevenLabs} save={saveElevenLabsKey} />
          <ApiKeyField id="fal-key" label="fal API Key" configured={fal} save={saveFalKey} />
          {status && (
            <p className="text-xs text-foreground/80">{status}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => setSettingsOpen(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
