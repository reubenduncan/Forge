import React, { useRef, useState } from "react";
import { FileUp, Plus } from "lucide-react";
import * as KotOR from "@/apps/forge/KotOR";
import { Button } from "@/apps/forge/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/apps/forge/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/apps/forge/ui/dialog";
import { assetKindLabel, projectAssetKinds, type AssetKind } from "./projectAssetKinds";
import { createDefaultTemplate } from "@/apps/forge/scene/sceneEditing";
import { blankDialogue } from "@/apps/forge/components/Dialogue/dialogueSource";
import { ProjectSession, refreshResourceIndex, findResourceFile, validResref, resourceScope, projectResourceFilename } from "@/apps/forge/project/projectData";
import { saveProjectAsset, importGlobalAssets } from "@/apps/forge/project/projectWorkflow";
import { moduleAssetFileFilter } from "@/apps/forge/module/moduleAssets";
import { mapExtToSelectionKind } from "@/apps/forge/fs/resourceKinds";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { openRoomInBlender, type BlenderExchange } from "@/apps/forge/module/roomBlender";
import { BlenderReload } from "@/apps/forge/components/Inspector/BlenderReload";

export type AddAssetInFolder = (folder: string, kind: AssetKind) => void;

export function AddProjectAssetMenu({ children }: {
  children: (action: React.ReactNode, details: React.ReactNode, addInFolder: AddAssetInFolder) => React.ReactNode;
}) {
  const project = ProjectSession.current;
  const module = useForgeStore(state => state.openModule?.name);
  const disabled = useForgeStore(state => state.playMode || state.projectBusy);
  const [kind, setKind] = useState<AssetKind | "roomGeometry">();
  const [name, setName] = useState("");
  const [scope, setScope] = useState("");
  const [folder, setFolder] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exchange, setExchange] = useState<BlenderExchange>();
  const input = useRef<HTMLInputElement>(null);
  const importScope = useRef<string | undefined>(undefined);

  const begin = (kind: AssetKind, folder?: string) => {
    const base = `new_${kind === "creature" ? "character" : kind}`.slice(0, 16);
    const used = new Set([...project.resourceFiles.values()].map(resource => resource.resref));
    let next = base;
    for (let i = 2; used.has(next); i++) {
      const suffix = `_${i}`;
      next = base.slice(0, 16 - suffix.length) + suffix;
    }
    setError(""); setKind(kind); setScope(""); setName(next); setFolder(folder);
  };

  const create = async () => {
    setError(""); setBusy(true);
    try {
      const resref = name.trim().toLowerCase();
      if (!project || !validResref(resref)) throw new Error("Use a resource name of 1–16 letters, numbers or underscores.");
      if (kind === "roomGeometry") {
        setExchange(await openRoomInBlender(undefined, true, resref));
        setKind(undefined);
        return;
      }
      const dt = KotOR.ResourceTypes;
      const resource = kind === "dialogue" ? { type: dt.dlg, buffer: blankDialogue().getExportBuffer() }
        : kind === "script" ? { type: dt.nss, buffer: new TextEncoder().encode("void main()\n{\n}\n") }
        : (() => { const { type, gff } = createDefaultTemplate(kind, resref); return { type, buffer: gff.getExportBuffer() }; })();
      await refreshResourceIndex(project);
      const destinationScope = folder === undefined ? scope || undefined : resourceScope(project, `${folder}/${projectResourceFilename({ ...resource, resref, part: "companion" })}`);
      if ([...project.resourceFiles.values()].some(file => file.resref === resref && file.type === resource.type &&
          (file.module === destinationScope || (folder === undefined && (!scope || !file.module))))) throw new Error("A resource already uses that name and type.");
      await saveProjectAsset(resref, resource.type, resource.buffer, destinationScope, folder);
      const ext = dt.getKeyByValue(resource.type);
      const filename = `${resref}.${ext}`;
      const path = `${destinationScope ? "module" : "project"}-asset:${filename}`;
      const projectResourcePath = findResourceFile(project, resref, resource.type, destinationScope)?.file;
      useForgeStore.getState().setSelection(folder === undefined && scope && ext === "dlg"
        ? { kind: "gff", id: `module-dlg:${resref}`, label: filename, data: { projectResourcePath } }
        : { kind: mapExtToSelectionKind(ext), id: path, label: filename,
            data: { name: filename, path, ext, resRef: resref, resType: resource.type, moduleAsset: !!destinationScope, projectAsset: !destinationScope, projectResourcePath, projectResourceModule: destinationScope } });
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
        {projectAssetKinds.map(({ kind, Icon }) => (
          <DropdownMenuItem key={kind} onSelect={() => begin(kind)}>
            <Icon /> New {assetKindLabel(kind)}
          </DropdownMenuItem>
        ))}
        {KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON && <DropdownMenuItem disabled={!!exchange || !module}
          onSelect={() => {
            setError("");
            setKind("roomGeometry");
            setName("");
            setFolder(undefined);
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
          <DialogTitle>New {kind === "roomGeometry" ? "Room in Blender" : assetKindLabel(kind)}</DialogTitle>
          <DialogDescription>{folder === undefined ? "Create a reusable resource in the project." : `Create a resource in ${folder}.`}</DialogDescription>
          <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void create(); }}>
            <label className="grid gap-1 text-xs">Resource name
              <input autoFocus maxLength={16} className="rounded border border-border bg-background p-2 text-sm"
                value={name} onChange={event => setName(event.target.value)} />
            </label>
            {folder === undefined && kind !== "roomGeometry" && <label className="grid gap-1 text-xs">Scope
              <select value={scope} onChange={event => setScope(event.target.value)} className="rounded border border-border bg-background p-2">
                <option value="">Shared project asset</option>
                {module && <option value={module}>{module}</option>}
              </select>
            </label>}
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || disabled}>{kind === "roomGeometry" ? "Open Blender" : "Create Asset"}</Button>
          </form>
        </DialogContent>}
      </Dialog>
      {!kind && error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
      {exchange && <div className="p-2 text-xs"><BlenderReload exchange={exchange} onClose={() => setExchange(undefined)} onReloaded={() => setExchange(undefined)} /></div>}
    </>,
    (folder, kind) => begin(kind, folder),
  );
}
