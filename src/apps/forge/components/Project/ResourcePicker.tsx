import React, { useCallback, useMemo, useState } from "react";
import { FileSearch } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { AssetBrowser } from "@/apps/forge/components/Assets/AssetBrowser";
import type { AssetChoice } from "@/apps/forge/components/Assets/AssetBrowserContext";
import { Button } from "@/apps/forge/ui/button";
import { ProjectSession, type IndexedResource } from "@/apps/forge/project/projectData";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

export const placeableExtensions = ["utc", "utp", "utd", "uti", "utt", "ute", "utw", "uts", "utm", "mdl"];

export function referenceExtensions(field: string): string[] | undefined {
  if (/^conversation$|^dialog(?:ue)?$|^dialogresref$/i.test(field)) return ["dlg"];
  if (/^(on|script|mod_on)|^active2?$|^endconver/i.test(field)) return ["nss", "ncs"];
  if (/sound|vo_resref|voice/i.test(field)) return ["wav", "bmu"];
  if (/inventoryres|equippedres|itemresref/i.test(field)) return ["uti"];
  if (/texture/i.test(field)) return ["tga", "tpc"];
  if (/model/i.test(field)) return ["mdl"];
  return undefined;
}

interface PickerProps {
  trigger: React.ReactElement;
  onSelect: (asset: AssetChoice) => void | Promise<void>;
  extensions?: readonly string[];
  title?: string;
  referenceOnly?: boolean;
  placement?: boolean;
  value?: string;
}

export function ResourcePicker({ trigger, onSelect, extensions, title = "Select Resource", referenceOnly, placement, value }: PickerProps) {
  const project = ProjectSession.current;
  const module = useForgeStore(state => state.openModule?.name);
  const revision = useForgeStore(state => state.projectRevision);
  const memoryScene = useForgeStore(state => state.moduleData?.memoryScene);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [choosing, setChoosing] = useState(false);

  const roomCompanions = useMemo(() => {
    if (!placement || !project) return undefined;
    return new Set([...project.resourceFiles.values()].filter(asset => asset.ext === "mdx" || asset.ext === "wok")
      .map(asset => `${asset.module ?? ""}:${asset.resref}.${asset.ext}`));
  }, [placement, project, revision]);
  const acceptProject = useCallback((file: IndexedResource) => {
    if (referenceOnly && file.module && (memoryScene || file.module !== module)) return false;
    if (!roomCompanions || file.ext !== "mdl") return true;
    return ["mdx", "wok"].every(ext => roomCompanions.has(`${file.module ?? ""}:${file.resref}.${ext}`) ||
      roomCompanions.has(`:${file.resref}.${ext}`));
  }, [referenceOnly, memoryScene, module, roomCompanions]);

  const choose = useCallback(async (asset: AssetChoice) => {
    if (choosing) return;
    setChoosing(true);
    setError("");
    try {
      await onSelect(asset);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setChoosing(false);
    }
  }, [choosing, onSelect]);

  return <Popover.Root open={open} onOpenChange={next => {
    if (!choosing) { setOpen(next); setError(""); }
  }}>
    <Popover.Trigger asChild>{trigger}</Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="left" align="start" sideOffset={6} collisionPadding={8} aria-label={title}
        className="z-[60] flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-lg"
        style={{ width: "min(22rem, calc(100vw - 1rem))", height: "min(26rem, var(--radix-popover-content-available-height))" }}>
        <div className="shrink-0 border-b border-border px-2 py-1.5 text-xs font-semibold">{title}</div>
        <div className="min-h-0 flex-1">
          <AssetBrowser extensions={extensions} onPick={choose} acceptProject={acceptProject} currentResref={value} disabled={choosing} />
        </div>
        {error && <p role="alert" className="shrink-0 p-2 text-xs text-destructive">{error}</p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

export function ResRefPickerButton({ field, value, extensions, onSelect, disabled }: {
  field: string; value?: string; extensions?: readonly string[]; onSelect: (resref: string) => void | Promise<void>; disabled?: boolean;
}) {
  const hasAssets = useForgeStore(state => !!(state.projectPath || state.gameDir));
  const busy = useForgeStore(state => state.playMode || state.projectBusy);
  if (!hasAssets) return null;
  return <ResourcePicker title={`Select ${field} resource`} extensions={extensions ?? referenceExtensions(field)}
    referenceOnly value={value} onSelect={asset => onSelect(asset.resref)} trigger={
      <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6 shrink-0 [&_svg]:size-3.5"
        title={`Pick ${field} resource`} aria-label={`Pick ${field} resource`} disabled={disabled || busy}>
        <FileSearch />
      </Button>
    } />;
}
