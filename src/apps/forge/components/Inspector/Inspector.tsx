import { ModuleGeometry } from "./ModuleGeometry";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import { FootprintGeometryInspector } from "./FootprintGeometryInspector";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
import { ProjectSession, readModuleDocument } from "@/apps/forge/project/projectData";
import { fromProjectGff } from "@/apps/forge/project/gffJson";
import { isTextResource } from "./textResourceTypes";
import { useUnsavedInspectorText } from "./TextResourceInspector";
import { ResourcePreview, supportsResourcePreview } from "./ResourcePreview";
import { readSelectedResource, selectionResource } from "@/apps/forge/fs/selectedResource";
import { sceneResourceField } from "@/apps/forge/scene/sceneResourceRename";
import { RoomGeometry } from "./RoomGeometry";
import React, { useEffect, useReducer, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Box, Image, Layers, Users, DoorOpen, Package, Swords, Volume2, Store, AlertTriangle, MapPin, Loader2 } from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import { useForgeStore, ForgeSelection } from "@/apps/forge/store/forgeStore";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { GFFFieldsView } from "@/apps/forge/components/Inspector/GFFFieldsView";
import { TemplateEditor } from "@/apps/forge/components/Inspector/template/TemplateEditor";
import { TEMPLATE_SCHEMAS } from "@/apps/forge/components/Inspector/template/schemas";
import { getInspectedDialogue, loadDialogue, selectedDialogue, subscribeToDialogueInspection } from "@/apps/forge/components/Dialogue/dialogueSource";
import { mapExtToSelectionKind } from "@/apps/forge/fs/resourceKinds";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import { SceneTransform } from "./SceneTransform";
import { ScenePlacement } from "./ScenePlacement";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { removeSceneObject, sceneObject, updateSceneLighting } from "@/apps/forge/scene/sceneEditing";
import { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import * as KotOR from "@/KotOR";

const Section: React.FC<{
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-border">
      <div
        className="flex h-7 items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer hover:bg-accent/40"
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {title}
      </div>
      {open && <div className="pb-1">{children}</div>}
    </div>
  );
};

const Prop: React.FC<{ label: string; value?: React.ReactNode }> = ({ label, value }) => (
  <div className="flex items-start gap-2 px-3 py-0.5 text-xs">
    <span className="min-w-[35%] shrink-0 text-muted-foreground">{label}</span>
    <span className="flex-1 break-all font-mono text-foreground/90">{value ?? "—"}</span>
  </div>
);

const Header: React.FC<{ icon: React.ReactNode; title: string; subtitle?: string }> = ({
  icon,
  title,
  subtitle,
}) => (
  <div className="flex items-center gap-2 border-b border-border px-3 py-2">
    <span className="text-primary">{icon}</span>
    <div className="min-w-0">
      <div className="truncate text-sm font-semibold">{title}</div>
      {subtitle && <div className="text-[11px] text-muted-foreground">{subtitle}</div>}
    </div>
  </div>
);

/** Right-hand inspector. Routes by selection kind and reads from ModuleSession. */
export const Inspector: React.FC = () => {
  useUnsavedInspectorText();
  const selection = useForgeStore((s) => s.selection);
  const playMode = useForgeStore((s) => s.playMode);
  const moduleData = useForgeStore((s) => s.moduleData);

  const [, sceneLoaded] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const controller = getSceneController();
    controller.addEventListener("onModuleLoaded", sceneLoaded);
    return () => controller.removeEventListener("onModuleLoaded", sceneLoaded);
  }, []);

  if (!selection) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
        Select an object, template, or resource to inspect it.
      </div>
    );
  }

  const session = moduleData && ModuleSession.current?.data.name === moduleData.name
    ? ModuleSession.current : null;

  const entry = selection.data as (Partial<ArchiveEntry> & { isArchiveEntry?: boolean; moduleAsset?: boolean; projectAsset?: boolean; projectFile?: boolean }) | undefined;
  const ext = entry?.ext?.toLowerCase() ?? "";
  const kind = ext ? mapExtToSelectionKind(ext) : selection.kind;
  const schema = TEMPLATE_SCHEMAS[kind];

  const documentName = selectionResource(selection)?.projectModuleName;
  if (documentName && (documentName !== session?.data.name || session?.data.memoryScene)) {
    return <ProjectModuleInspector key={selection.id} name={documentName} />;
  }
  if (entry?.projectFile && !documentName) return <ResourceView key={selection.id} selection={selection} isGff={kind === "gff" || !!schema} />;

  if (kind === "gff" || ext === "jrl" || supportsResourcePreview(ext, entry?.name) || ((entry?.isArchiveEntry || entry?.moduleAsset || entry?.projectAsset) && !schema)) {
    return <ResourceView key={selection.id} selection={selection} isGff={kind === "gff"} />;
  }

  const instance = selection.data as { type?: string; index?: number };
  const object = instance?.type && typeof instance.index === "number"
    ? sceneObject(instance.type, instance.index)
    : undefined;
  const resourceReference = object && sceneResourceField(object)?.getValue();
  const canEditModule = !!session?.payload?.git && !playMode;

  if (schema) {
    const icon =
      kind === "creature" ? <Users className="h-4 w-4" /> :
      kind === "door" ? <DoorOpen className="h-4 w-4" /> :
      kind === "placeable" ? <Package className="h-4 w-4" /> :
      kind === "item" ? <Swords className="h-4 w-4" /> :
      kind === "trigger" ? <AlertTriangle className="h-4 w-4" /> :
      kind === "waypoint" ? <MapPin className="h-4 w-4" /> :
      kind === "sound" ? <Volume2 className="h-4 w-4" /> :
      kind === "store" ? <Store className="h-4 w-4" /> :
      <Box className="h-4 w-4" />;

    return (
      <div className="flex h-full flex-col forge-scroll">
        <Header icon={icon} title={selection.label || selection.id} subtitle={schema.label} />
        <div className="flex-1 overflow-auto">
          {object && !playMode && <Section title="Transform">
            {resourceReference && <Prop label="Resource Reference" value={resourceReference} />}
            <SceneTransform key={object.uuid} object={object} />
            <RemoveObject object={object} />
          </Section>}
          {(object instanceof ForgeTrigger || object instanceof ForgeEncounter) && !playMode && <Section title="Footprint Geometry">
            <FootprintGeometryInspector key={object.uuid} footprint={object} />
          </Section>}
          <TemplateEditor key={selection.id} selection={selection} schema={schema} />
        </div>
      </div>
    );
  }

  // --- Module-level selection (.ifo / .are) ---
  if (selection.kind === "module" || documentName) {
    const ifo = session?.getModuleGFF("ifo");
    const are = session?.getModuleGFF("are");
    const data = moduleData;
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Layers className="h-4 w-4" />} title={moduleData?.displayName ?? moduleData?.name ?? selection.label ?? "Module"} subtitle="Module" />
        {(ifo || are) ? (
          <>
            {canEditModule && <>
              <Section title="Add Object"><ScenePlacement /></Section>
              <Section title="Module Geometry"><div className="p-3 text-xs"><ModuleGeometry /></div></Section>
            </>}
            {ifo && (
              <Section title="Module Info (.ifo)">
                <GFFFieldsView struct={ifo.RootNode} editing={canEditModule ? {
                  allows: (field, depth) => depth === 0 && field.getLabel() !== "Mod_Entry_Area",
                  changed: () => {
                    session.revision++;
                    getSceneController().processEventListener("onScenePropertiesChanged");
                  },
                } : undefined} />
              </Section>
            )}
            {are && (
              <Section title="Area (.are)" defaultOpen={false}>
                <GFFFieldsView struct={are.RootNode} editing={canEditModule ? {
                  allows: (field, depth) => depth === 0 && field.getLabel() !== "ID",
                  changed: () => {
                    session.revision++;
                    updateSceneLighting(are);
                    getSceneController().processEventListener("onScenePropertiesChanged");
                  },
                } : undefined} />
              </Section>
            )}
          </>
        ) : (
          <Section title="Summary">
            <Prop label="Module" value={data?.name} />
            <Prop label="Area" value={data?.areaResref} />
            <Prop label="IFO" value={data?.ifoResref} />
            <Prop label="ARE" value={data?.areResref} />
            <Prop label="GIT" value={data?.gitResref} />
            <Prop label="Components" value={data?.components.length} />
          </Section>
        )}
      </div>
    );
  }

  // --- Module component instance (creature/door/... from the module tree) ---
  const isInstance =
    selection.data &&
    typeof (selection.data as any).index === "number" &&
    typeof (selection.data as any).type === "string";

  if (isInstance) {
    const { type } = selection.data as { type: string };
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Box className="h-4 w-4" />} title={selection.label || selection.id} subtitle={type} />
        {object && !playMode && <Section title="Transform">
          {resourceReference && <Prop label="Resource Reference" value={resourceReference} />}
          <SceneTransform key={object.uuid} object={object} />
          <RemoveObject object={object} />
        </Section>}
        {object instanceof ForgeRoom && !playMode && <Section title="Room Geometry">
          <RoomGeometry key={object.uuid} room={object} />
        </Section>}
      </div>
    );
  }

  // --- Scene object selected directly in the 3D viewport ---
  if ((selection.data as any)?.scene) {
    const { type } = selection.data as { type?: string };
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Box className="h-4 w-4" />} title={selection.label || "Scene object"} subtitle={type || "object"} />
        <Section title="Scene Object">
          <Prop label="Kind" value={type} />
          <Prop label="Label" value={selection.label} />
        </Section>
      </div>
    );
  }

  // --- File resource selection (from the file tree) ---
  const icon =
    selection.kind === "texture" ? (
      <Image className="h-4 w-4" />
    ) : selection.kind === "model" ? (
      <Box className="h-4 w-4" />
    ) : (
      <FileText className="h-4 w-4" />
    );

  return (
    <div className="h-full overflow-auto forge-scroll">
      <Header icon={icon} title={selection.label || selection.id} subtitle={selection.kind} />
      <Section title="Resource">
        <Prop label="Name" value={entry?.name || selection.label} />
        <Prop label="Path" value={entry?.path || selection.id} />
        <Prop label="Type" value={ext || selection.kind} />
      </Section>
      <div className={cn("px-3 py-2 text-[11px] text-muted-foreground")}>
        {selection.kind === "model"
          ? "A 3D model viewer for this resource is coming with the scene work (Phase 6)."
          : selection.kind === "texture"
          ? "A texture preview is coming with the inspector asset viewers."
          : "Open this resource to inspect its contents."}
      </div>
    </div>
  );
};

function RemoveObject({ object }: { object: NonNullable<ReturnType<typeof sceneObject>> }) {
  return <button type="button" className="mx-3 mb-2 text-xs text-destructive disabled:opacity-50"
    onClick={() => removeSceneObject(object)}>Remove from Scene</button>;
}

function ProjectModuleInspector({ name }: { name: string }) {
  const [fields, setFields] = useState<{ ifo: KotOR.GFFObject; are: KotOR.GFFObject }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const project = ProjectSession.current;
    if (project) void readModuleDocument(project, name).then(document => {
      if (!cancelled) setFields({ ifo: fromProjectGff(document.ifo.gff), are: fromProjectGff(document.are.gff) });
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, [name]);
  return <div className="h-full overflow-auto forge-scroll">
    <Header icon={<Layers className="h-4 w-4" />} title={name} subtitle="Module" />
    {error && <p role="alert" className="px-3 py-1 text-xs text-destructive">{error}</p>}
    {!fields && !error && <p className="px-3 py-1 text-xs">Loading module properties…</p>}
    {fields && <>
      <Section title="Module Info (.ifo)"><GFFFieldsView struct={fields.ifo.RootNode} /></Section>
      <Section title="Area (.are)" defaultOpen={false}><GFFFieldsView struct={fields.are.RootNode} /></Section>
    </>}
  </div>;
}

const ResourceView: React.FC<{ selection: ForgeSelection; isGff: boolean }> = ({ selection, isGff }) => {
  const entry = selection.data as (ArchiveEntry & { isArchiveEntry?: boolean; projectFile?: boolean }) | undefined;
  const archived = !!entry?.isArchiveEntry;
  const path = entry?.path ?? selection.id;
  const [loading, setLoading] = useState(isGff);
  const [gff, setGff] = useState<KotOR.GFFObject>();
  const [error, setError] = useState("");
  const [, refresh] = useReducer(n => n + 1, 0);

  useEffect(() => {
    if (!isGff) return;
    let cancelled = false;
    const dialogue = entry?.projectFile ? undefined : selectedDialogue(selection);
    const sync = () => {
      const current = dialogue && getInspectedDialogue(dialogue);
      if (!current || cancelled) return;
      setGff(current);
      setLoading(false);
      setError("");
      refresh();
    };
    const unsubscribe = dialogue ? subscribeToDialogueInspection(sync) : undefined;
    const load = async () => {
      try {
        let original: KotOR.GFFObject;
        if (dialogue) {
          original = getInspectedDialogue(dialogue) ?? await loadDialogue(dialogue);
        } else {
          const resource = selectionResource(selection);
          const buffer = resource ? await readSelectedResource(resource) : await KotOR.GameFileSystem.readFile(path);
          if (!buffer?.length) throw new Error("Empty resource");
          original = new KotOR.GFFObject(buffer);
        }
        if (!cancelled) setGff((dialogue && getInspectedDialogue(dialogue)) ?? original);
      } catch (error) {
        if (!cancelled && !(dialogue && getInspectedDialogue(dialogue))) setError(String(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; unsubscribe?.(); };
  }, [selection, isGff, archived, entry, path]);

  const isText = entry && isTextResource(entry.ext, entry.name);
  return (
    <div className={cn("h-full forge-scroll", isText ? "flex flex-col overflow-hidden" : "overflow-auto")}>
      <Header icon={isGff ? <FileText className="h-4 w-4" /> : <Box className="h-4 w-4" />}
        title={entry?.name ?? selection.label ?? selection.id} subtitle={entry?.ext ?? selection.kind} />
      <Section title={archived ? `${entry.archiveType.toUpperCase()} Resource` : "Resource"}>
        <Prop label="Name" value={entry?.name ?? selection.label} />
        {archived ? <>
          <Prop label="Archive" value={entry.archivePath} />
          <Prop label="ResRef" value={entry.resRef} />
          <Prop label="Type" value={`${entry.ext} (${entry.resType})`} />
          <Prop label="Size" value={`${entry.size} bytes`} />
        </> : <Prop label="Path" value={path} />}
      </Section>
      {loading && (
        <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading…
        </div>
      )}
      {error && <p role="alert" className="px-3 py-1 text-xs text-destructive">{error}</p>}
      {gff && <Section title="GFF Fields"><GFFFieldsView struct={gff.RootNode} /></Section>}
      {!isGff && entry && supportsResourcePreview(entry.ext, entry.name) && <ResourcePreview entry={entry} />}

    </div>
  );
};
