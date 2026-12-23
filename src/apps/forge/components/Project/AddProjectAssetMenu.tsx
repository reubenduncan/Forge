import React, { useRef, useState } from "react";
import { FileUp, MessageSquare, Plus, FileCode } from "lucide-react";
import * as KotOR from "@/apps/forge/KotOR";
import { Button } from "@/apps/forge/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/apps/forge/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/apps/forge/ui/dialog";
import { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";
import { COMPONENT_GROUPS } from "@/apps/forge/module/moduleTypes";
import { createDefaultTemplate, type PlacementType } from "@/apps/forge/scene/sceneEditing";
import { blankDialogue } from "@/apps/forge/components/Dialogue/dialogueSource";
import { ProjectSession, refreshResourceIndex, findResourceFile, validResref } from "@/apps/forge/project/projectData";
import { saveProjectAsset, importGlobalAssets } from "@/apps/forge/project/projectWorkflow";
import { moduleAssetFileFilter } from "@/apps/forge/module/moduleAssets";
import { mapExtToSelectionKind } from "@/apps/forge/fs/resourceKinds";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { openRoomInBlender, type BlenderExchange } from "@/apps/forge/module/roomBlender";
import { BlenderReload } from "@/apps/forge/components/Inspector/BlenderReload";

type AssetKind = Exclude<PlacementType, "room" | "camera"> | "dialogue" | "script";

export function AddProjectAssetMenu({ children }: {
  children: (action: React.ReactNode, details: React.ReactNode) => React.ReactNode;
}) {
  const project = ProjectSession.current;
  const module = useForgeStore(state => state.openModule?.name);
  const disabled = useForgeStore(state => state.playMode || state.projectBusy);
  const [kind, setKind] = useState<AssetKind>();
  const [name, setName] = useState("");
  const [scope, setScope] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exchange, setExchange] = useState<BlenderExchange>();
  const input = useRef<HTMLInputElement>(null);
  const importScope = useRef<string | undefined>(undefined);

  const begin = (kind: AssetKind) => {
    const base = `new_${kind === "creature" ? "character" : kind}`.slice(0, 16);
    const used = new Set([...project.resourceFiles.values()].map(resource => resource.resref));
    let next = base;
    for (let i = 2; used.has(next); i++) {
      const suffix = `_${i}`;
      next = base.slice(0, 16 - suffix.length) + suffix;
    }
    setError(""); setKind(kind); setScope(""); setName(next);
  };

  const create = async () => {
    setError(""); setBusy(true);
    try {
      const resref = name.trim().toLowerCase();
      if (!project || !validResref(resref)) throw new Error("Use a resource name of 1–16 letters, numbers or underscores.");
      const dt = KotOR.ResourceTypes;
      const resource = kind === "dialogue" ? { type: dt.dlg, buffer: blankDialogue().getExportBuffer() }
        : kind === "script" ? { type: dt.nss, buffer: new TextEncoder().encode("void main()\n{\n}\n") }
        : (() => { const { type, gff } = createDefaultTemplate(kind, resref); return { type, buffer: gff.getExportBuffer() }; })();
      await refreshResourceIndex(project);
      if ([...project.resourceFiles.values()].some(file => file.resref === resref && file.type === resource.type &&
          (!scope || !file.module || file.module === scope))) throw new Error("A resource already uses that name and type.");
      await saveProjectAsset(resref, resource.type, resource.buffer, scope || undefined);
      const ext = dt.getKeyByValue(resource.type);
      const filename = `${resref}.${ext}`;
      const path = `${scope ? "module" : "project"}-asset:${filename}`;
      const projectResourcePath = findResourceFile(project, resref, resource.type, scope || undefined)?.file;
      useForgeStore.getState().setSelection(scope && ext === "dlg"
        ? { kind: "gff", id: `module-dlg:${resref}`, label: filename, data: { projectResourcePath } }
        : { kind: mapExtToSelectionKind(ext), id: path, label: filename,
            data: { name: filename, path, ext, resRef: resref, resType: resource.type, moduleAsset: !!scope, projectAsset: !scope, projectResourcePath, projectResourceModule: scope || undefined } });
      setKind(undefined);
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };

  return children(
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="h-6 gap-1 px-2 [&_svg]:size-3"
        disabled={!project || disabled || busy}><Plus /> Add</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => { importScope.current = undefined; input.current?.click(); }}><FileUp /> Import Shared Assets…</DropdownMenuItem>
        <DropdownMenuItem disabled={!module} onSelect={() => { importScope.current = module; input.current?.click(); }}><FileUp /> Import Module Assets…</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => begin("dialogue")}><MessageSquare /> New Dialogue</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => begin("script")}><FileCode /> New Script</DropdownMenuItem>
        {COMPONENT_GROUPS.filter(group => group.type !== "camera" && group.type !== "room").map(({ type }) => {
          const Icon = MODULE_COMPONENT_ICONS[type];
          return <DropdownMenuItem key={type} onSelect={() => begin(type as AssetKind)}>
            <Icon /> New {type === "creature" ? "Character" : type[0].toUpperCase() + type.slice(1)}
          </DropdownMenuItem>;
        })}
        {KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON && <DropdownMenuItem disabled={!!exchange || !module}
          onSelect={async () => {
            setBusy(true); setError("");
            try { setExchange(await openRoomInBlender(undefined, true)); }
            catch (reason) { setError(String(reason)); }
            finally { setBusy(false); }
          }}><Plus /> New Room in Blender…</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>,
    <>
      <input ref={input} type="file" accept={moduleAssetFileFilter} multiple hidden aria-label="Import project assets"
        onChange={async event => {
          const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = "";
          if (!files.length) return;
          setBusy(true); setError("");
          try { await importGlobalAssets(files, importScope.current); }
          catch (reason) { setError(String(reason)); }
          finally { setBusy(false); }
        }} />
      <Dialog open={!!kind} onOpenChange={open => { if (!open && !busy) setKind(undefined); }}>
        {kind && <DialogContent>
          <DialogTitle>New {kind === "creature" ? "Character" : kind && kind[0].toUpperCase() + kind.slice(1)}</DialogTitle>
          <DialogDescription>Create a reusable resource in the project.</DialogDescription>
          <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void create(); }}>
            <label className="grid gap-1 text-xs">Resource name
              <input autoFocus maxLength={16} className="rounded border border-border bg-background p-2 text-sm"
                value={name} onChange={event => setName(event.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">Scope
              <select value={scope} onChange={event => setScope(event.target.value)} className="rounded border border-border bg-background p-2">
                <option value="">Shared project asset</option>
                {module && <option value={module}>{module}</option>}
              </select>
            </label>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || disabled}>Create Asset</Button>
          </form>
        </DialogContent>}
      </Dialog>
      {!kind && error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
      {exchange && <div className="p-2 text-xs"><BlenderReload exchange={exchange} onClose={() => setExchange(undefined)} onReloaded={() => setExchange(undefined)} /></div>}
    </>
  );
}
