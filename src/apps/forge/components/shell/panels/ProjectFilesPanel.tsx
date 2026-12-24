import { ProjectEntryMenu } from "@/apps/forge/components/Project/ProjectEntryMenu";
import { selectedDialogue } from "@/apps/forge/components/Dialogue/dialogueSource";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { AddProjectAssetMenu } from "@/apps/forge/components/Project/AddProjectAssetMenu";
import { isTextResource } from "@/apps/forge/components/Inspector/textResourceTypes";
import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Layers, Folder, FolderOpen, File, RefreshCw } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { PanelSection } from "@/apps/forge/components/shell/PanelSection";
import { useForgeStore, type ForgeSelection } from "@/apps/forge/store/forgeStore";
import { ProjectSession, assetIdentity } from "@/apps/forge/project/projectData";
import { listProjectDirectory, readProjectFile } from "@/apps/forge/project/projectDisk";
import { importProjectModule, openProjectModule, refreshProjectAssets } from "@/apps/forge/project/projectWorkflow";
import { mapExtToSelectionKind, moduleArchiveSource } from "@/apps/forge/fs/resourceKinds";
import { extOf } from "@/apps/forge/fs/fileTree";
import { canPlaceAsset, dragSceneAsset } from "@/apps/forge/scene/sceneAssetDrop";
import { cn } from "@/apps/forge/ui/lib/utils";

const row = "flex h-6 w-full items-center gap-1 px-2 text-left text-xs hover:bg-accent/60 truncate";
type DiskEntry = Awaited<ReturnType<typeof listProjectDirectory>>[number];

function assetEntry(file: string, scope: "moduleAsset" | "projectAsset") {
  try {
    const { resref, ext, type } = assetIdentity(file);
    const name = `${resref}.${ext}`;
    const path = `${scope === "moduleAsset" ? "module" : "project"}-asset:${name}`;
    return { name, path, ext, resRef: resref, resType: type, [scope]: true, isDir: false };
  } catch {
    return undefined;
  }
}

function resourceSelection(entry: ReturnType<typeof assetEntry>, moduleAsset = false): ForgeSelection {
  if (moduleAsset && entry.ext === "dlg") {
    return { kind: "gff", id: `module-dlg:${entry.resRef}`, label: entry.name };
  }
  return { kind: mapExtToSelectionKind(entry.ext), id: entry.path, label: entry.name, data: entry };
}

function ProjectFileRow({ name, path, depth, onError }: {
  name: string; path: string; depth: number; onError: (error: string) => void;
}) {
  const busy = useForgeStore(state => state.projectBusy || state.playMode);
  const openModule = useForgeStore(state => state.openModule);
  const moduleData = useForgeStore(state => state.moduleData);
  const selection = useForgeStore(state => state.selection);
  const setSelection = useForgeStore(state => state.setSelection);
  const moduleFile = /^modules\/([a-z0-9_]{1,16})\.json$/i.exec(path);
  const archive = moduleArchiveSource({ name, path, ext: extOf(name) });
  const resource = ProjectSession.current?.resourceFiles.get(path);
  const moduleAsset = resource?.module;
  const entry = resource ? { ...assetEntry(name, moduleAsset ? "moduleAsset" : "projectAsset"), projectResourcePath: path, projectResourceModule: moduleAsset } : undefined;
  const active = !moduleAsset || (openModule?.name === moduleAsset && !!moduleData && !moduleData.memoryScene);
  const placeable = !!entry && canPlaceAsset(entry);
  const diskId = `project-file:${path}`;
  const textFile = !moduleFile && !resource?.json && isTextResource(extOf(name), name);
  const diskSelection: ForgeSelection = {
    kind: "resource", id: diskId, label: name, data: {
      name, path, ext: extOf(name), projectFile: true, isDir: false, projectModuleName: moduleFile?.[1].toLowerCase(),
    },
  };
  const inspectorSelection = textFile || !entry ? diskSelection
    : { ...resourceSelection(entry, active && !!moduleAsset), id: diskId, data: entry };
  const selected = selection?.id === diskId ||
    (entry && active && selection?.id === resourceSelection(entry, !!moduleAsset).id);

  const open = async () => {
    try {
      if (moduleFile) {
        const moduleName = moduleFile[1].toLowerCase();
        if (openModule?.name === moduleName && moduleData && !moduleData.memoryScene) {
          setSelection({ kind: "module", id: `module:${moduleName}`, label: moduleData.displayName ?? moduleName });
        } else await openProjectModule(moduleName);
      }
      else if (archive) {
        const project = ProjectSession.current;
        if (project) await importProjectModule(archive, file => readProjectFile(project.target, file));
      } else if (entry && active && ["dlg", "jrl", "2da"].includes(entry.ext)) {
        setSelection(resourceSelection(entry, !!moduleAsset));
      }
    } catch (reason) { onError(String(reason)); }
  };

  const fileRow = <button type="button" title={path} disabled={busy} className={cn(row, selected && "bg-accent")}
    style={{ paddingLeft: 8 + depth * 14 + 14 }}
    draggable={placeable && !busy} onDragStart={event => { if (placeable && !busy) dragSceneAsset(event.dataTransfer, entry); }}
    onClick={() => setSelection({ ...inspectorSelection, inspectorOnly: true })} onDoubleClick={() => void open()}>
    {moduleFile || archive ? <Layers size={13} className="shrink-0 text-primary" /> : <File size={13} className="shrink-0" />}
    <span className="truncate">{name}</span>
  </button>;
  const dialogue = resource?.ext === "dlg" && moduleAsset && active && ModuleSession.current?.data.name === moduleAsset
    ? selectedDialogue(resourceSelection(entry, true)) : undefined;
  return <ProjectEntryMenu path={path} name={name} dialogue={dialogue} onError={onError}>{fileRow}</ProjectEntryMenu>;
}

interface DirectoryProps {
  project: ProjectSession;
  path: string;
  depth: number;
  revision: number;
  onError: (error: string) => void;
}

function ProjectDirectory({ project, path, depth, revision, onError }: DirectoryProps) {
  const [entries, setEntries] = useState<DiskEntry[]>([]);
  useEffect(() => {
    let active = true;
    void listProjectDirectory(project.target, path).then(items => {
      if (active) setEntries(items.sort((a, b) => Number(b.directory) - Number(a.directory) ||
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })));
    }).catch(reason => { if (active) onError(String(reason)); });
    return () => { active = false; };
  }, [project, path, revision]);

  return <>{entries.map(entry => {
    const childPath = path ? `${path}/${entry.name}` : entry.name;
    return entry.directory
      ? <ProjectFolder key={childPath} project={project} path={childPath} depth={depth} revision={revision} onError={onError} name={entry.name} />
      : <ProjectFileRow key={childPath} name={entry.name} path={childPath} depth={depth} onError={onError} />;
  })}</>;
}

function ProjectFolder({ name, ...props }: DirectoryProps & { name: string }) {
  const { path, depth } = props;
  const [open, setOpen] = useState(path === "modules" || path === "override" || path === "build");
  const selectedPath = useForgeStore(state => {
    const data = state.selection?.data as { projectResourcePath?: string; projectFile?: boolean; path?: string };
    return data?.projectResourcePath ?? (data?.projectFile ? data.path : undefined);
  });
  useEffect(() => { if (selectedPath?.startsWith(path + "/")) setOpen(true); }, [selectedPath, path]);
  const Chevron = open ? ChevronDown : ChevronRight;
  const Icon = open ? FolderOpen : Folder;
  return <>
    <ProjectEntryMenu path={path} name={name} directory onError={props.onError}>
      <button type="button" title={path} aria-expanded={open} className={row} style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => setOpen(value => !value)}>
        <Chevron size={13} className="shrink-0 text-muted-foreground" />
        <Icon size={13} className="shrink-0 text-amber-400/80" />
        <span className="truncate">{name}</span>
      </button>
    </ProjectEntryMenu>
    {open && <ProjectDirectory {...props} depth={depth + 1} />}
  </>;
}

export function ProjectFilesPanel() {
  const projectPath = useForgeStore(state => state.projectPath);
  const revision = useForgeStore(state => state.projectRevision);
  const busy = useForgeStore(state => state.projectBusy || state.playMode);
  const [error, setError] = useState("");
  const project = ProjectSession.current;

  return <AddProjectAssetMenu>{(action, details) => <PanelSection title="Project Files" actions={<>
    {action}
    <Button size="icon-sm" variant="ghost" className="h-6 w-6 [&_svg]:size-3.5" title="Refresh project files" aria-label="Refresh project files"
      disabled={!project || busy} onClick={() => {
        setError("");
        useForgeStore.getState().refreshProject();
        void refreshProjectAssets().catch(reason => setError(String(reason)));
      }}><RefreshCw /></Button>
  </>}>
    {details}
    {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
    {project && <ProjectDirectory key={projectPath} project={project} path="" depth={0} revision={revision} onError={setError} />}
  </PanelSection>}</AddProjectAssetMenu>;
}
