import React, { useEffect, useReducer, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Box, Image, Layers, Users, DoorOpen, Package, Swords, Volume2, Store, AlertTriangle, MapPin, Loader2 } from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import { useForgeStore, ForgeSelection } from "@/apps/forge/store/forgeStore";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { GFFFieldsView } from "@/apps/forge/components/Inspector/GFFFieldsView";
import { TemplateEditor } from "@/apps/forge/components/Inspector/template/TemplateEditor";
import { TEMPLATE_SCHEMAS } from "@/apps/forge/components/Inspector/template/schemas";
import { getArchiveProvider } from "@/apps/forge/fs/archiveProvider";
import type { ArchiveEntry } from "@/apps/forge/fs/archiveTypes";
import { SceneTransform } from "./SceneTransform";
import { ScenePlacement } from "./ScenePlacement";
import { getSceneController } from "@/apps/forge/scene/sceneController";
import { refreshComponents, removeSceneObject, sceneObject, syncSceneTransform, updateSceneLighting } from "@/apps/forge/scene/sceneEditing";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ForgeCamera } from "@/apps/forge/module-editor/ForgeCamera";
import { ForgeEncounter } from "@/apps/forge/module-editor/ForgeEncounter";
import { ForgeTrigger } from "@/apps/forge/module-editor/ForgeTrigger";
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

  const session = ModuleSession.current;

  // --- Archive resource (inside a .bif / .mod / .rim / .erf) ---
  // Check before template routing so archive entries always load via ArchiveResourceView
  if ((selection.data as any)?.isArchiveEntry === true) {
    return <ArchiveResourceView key={selection.id} selection={selection} />;
  }

  const instance = selection.data as { type?: string; index?: number };
  const object = instance?.type && typeof instance.index === "number"
    ? sceneObject(instance.type, instance.index)
    : undefined;
  const instanceFields = object?.sourceStruct;
  const canEditModule = !!session?.payload?.git && !playMode;

  // --- Template-kind routing (creature, door, placeable, item, etc.) ---
  const TEMPLATE_KINDS = new Set(["creature", "door", "placeable", "item", "trigger", "waypoint", "sound", "store", "encounter"]);
  if (TEMPLATE_KINDS.has(selection.kind)) {
    const schema = TEMPLATE_SCHEMAS[selection.kind];
    const icon =
      selection.kind === "creature" ? <Users className="h-4 w-4" /> :
      selection.kind === "door" ? <DoorOpen className="h-4 w-4" /> :
      selection.kind === "placeable" ? <Package className="h-4 w-4" /> :
      selection.kind === "item" ? <Swords className="h-4 w-4" /> :
      selection.kind === "trigger" ? <AlertTriangle className="h-4 w-4" /> :
      selection.kind === "waypoint" ? <MapPin className="h-4 w-4" /> :
      selection.kind === "sound" ? <Volume2 className="h-4 w-4" /> :
      selection.kind === "store" ? <Store className="h-4 w-4" /> :
      <Box className="h-4 w-4" />;

    return (
      <div className="flex h-full flex-col forge-scroll">
        <Header icon={icon} title={selection.label || selection.id} subtitle={schema?.label ?? selection.kind} />
        <div className="flex-1 overflow-auto">
          {object && !playMode && <Section title="Transform">
            <SceneTransform key={object.uuid} object={object} />
            <RemoveObject object={object} />
          </Section>}
          {instanceFields && <Section title="Instance" defaultOpen={false}>
            <InstanceFields object={object} />
          </Section>}
          {schema ? (
            <TemplateEditor selection={selection} schema={schema} />
          ) : (
            <Section title="Template">
              <Prop label="Kind" value={selection.kind} />
              <Prop label="Label" value={selection.label} />
            </Section>
          )}
        </div>
      </div>
    );
  }

  // --- Module-level selection (.ifo / .are) ---
  if (selection.kind === "module") {
    const ifo = session?.getModuleGFF("ifo");
    const are = session?.getModuleGFF("are");
    const data = moduleData;
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Layers className="h-4 w-4" />} title={moduleData?.name ?? selection.label ?? "Module"} subtitle="Module" />
        {(ifo || are) ? (
          <>
            {canEditModule && <Section title="Add Object"><ScenePlacement /></Section>}
            {ifo && (
              <Section title="Module Info (.ifo)">
                <GFFFieldsView struct={ifo.RootNode} editing={canEditModule ? {
                  allows: (field, depth) => depth === 0 && field.getLabel() !== "Mod_Entry_Area",
                  changed: () => { session.revision++; },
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
    const { type, index } = selection.data as { type: string; index: number };
    const struct = session?.getComponentStruct(type, index);
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Box className="h-4 w-4" />} title={selection.label || selection.id} subtitle={type} />
        {object && !playMode && <Section title="Transform">
          <SceneTransform key={object.uuid} object={object} />
          <RemoveObject object={object} />
        </Section>}
        {struct ? (
          <Section title={`${type} instance (GIT)`}>
            {object ? <InstanceFields object={object} /> : <GFFFieldsView struct={struct} />}
          </Section>
        ) : (
          <Section title="Instance">
            <Prop label="Kind" value={type} />
            <Prop label="Label" value={selection.label} />
            <Prop label="Index" value={index} />
            <div className="px-3 py-1 text-[11px] text-muted-foreground">
              GIT field data is available when a real module is loaded.
            </div>
          </Section>
        )}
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
  const entry = selection.data as any;
  const ext = entry?.ext as string | undefined;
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
  const lastRoom = object instanceof ForgeRoom && object.area.rooms.length <= 1;
  return <button type="button" className="mx-3 mb-2 text-xs text-destructive disabled:opacity-50"
    disabled={lastRoom} onClick={() => removeSceneObject(object)}>Remove from Scene</button>;
}

function InstanceFields({ object }: { object: NonNullable<ReturnType<typeof sceneObject>> }) {
  const playMode = useForgeStore(state => state.playMode);
  const transformField = /^(?:[XYZ](?:Position|Orientation)?|Bearing|Pitch|Position|Orientation)$/;
  return <GFFFieldsView key={object.uuid} struct={object.sourceStruct} editing={playMode ? undefined : {
    allows: (field, depth) => depth === 0
      ? !transformField.test(field.getLabel()) && !["TemplateResRef", "RoomName", "CameraID"].includes(field.getLabel())
      : (object instanceof ForgeTrigger || object instanceof ForgeEncounter) &&
        ["PointX", "PointY", "PointZ"].includes(field.getLabel()),
    changed: field => {
      if (ModuleSession.current) ModuleSession.current.revision++;
      if (object instanceof ForgeRoom) {
        if (field.getLabel() === "AmbientScale") object.setAmbientScale(field.getValue());
        if (field.getLabel() === "EnvAudio") object.setEnvAudio(field.getValue());
      } else if (object instanceof ForgeCamera) {
        if (field.getLabel() === "FieldOfView") {
          object.fov = field.getValue();
          object.perspectiveCamera.fov = object.fov;
          object.perspectiveCamera.updateProjectionMatrix();
        }
        if (field.getLabel() === "Height") object.height = field.getValue();
        if (field.getLabel() === "MicRange") object.micRange = field.getValue();
        syncSceneTransform(object, false, false);
      } else {
        object.setGITInstance(object.sourceStruct);
        if (object instanceof ForgeTrigger || object instanceof ForgeEncounter) void object.load();
        if (field.getLabel() === "Tag" && ModuleSession.current) refreshComponents(ModuleSession.current);
      }
    },
  }} />;
}

const GFF_EXTS = new Set(["ifo", "are", "git", "gff", "dlg", "jrl", "fac", "gui", "bic", "2da", "utc", "utd", "ute", "uti", "utm", "utp", "uts", "utt", "utw"]);

const ArchiveResourceView: React.FC<{ selection: ForgeSelection }> = ({ selection }) => {
  const archiveEntry = selection.data as ArchiveEntry & { isArchiveEntry: true };
  const session = ModuleSession.current;
  const source = session?.payload.modulePath as string | undefined;
  const companion = source?.replace(/\.rim$/i, "_s.rim");
  const dialogue = source?.replace(/\.(?:rim|mod)$/i, "_dlg.erf");
  const playMode = useForgeStore(state => state.playMode);
  const editable = archiveEntry.ext === "dlg" && !!source &&
    [source.toLowerCase(), companion?.toLowerCase(), dialogue?.toLowerCase()].includes(archiveEntry.archivePath.toLowerCase());
  const key = resourceKey(archiveEntry.resRef, archiveEntry.resType);
  const [loading, setLoading] = useState(false);
  const [gff, setGff] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const isGff = GFF_EXTS.has(archiveEntry.ext);

  useEffect(() => {
    if (!isGff) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setGff(null);

    (async () => {
      try {
        const edited = editable && session.editedResources.get(key);
        if (edited) {
          if (!cancelled) setGff(edited.gff);
          return;
        }
        const provider = getArchiveProvider();
        const buffer = await provider.readResource(archiveEntry);
        if (cancelled) return;
        if (!buffer || buffer.byteLength === 0) {
          setError("Empty resource");
          return;
        }
        const gffObj = new KotOR.GFFObject(buffer);
        setGff(gffObj);
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [selection.id]);

  const archiveLabel = archiveEntry.archiveType.toUpperCase();

  return (
    <div className="h-full overflow-auto forge-scroll">
      <Header icon={isGff ? <FileText className="h-4 w-4" /> : <Box className="h-4 w-4" />} title={archiveEntry.name} subtitle={archiveEntry.ext} />
      <Section title={`${archiveLabel} Resource`}>
        <Prop label="Name" value={archiveEntry.name} />
        <Prop label="Archive" value={archiveEntry.archivePath} />
        <Prop label="ResRef" value={archiveEntry.resRef} />
        <Prop label="Type" value={`${archiveEntry.ext} (${archiveEntry.resType})`} />
        <Prop label="Size" value={`${archiveEntry.size} bytes`} />
      </Section>
      {loading && (
        <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading…
        </div>
      )}
      {error && (
        <Section title="Error">
          <div className="px-3 py-1 text-xs text-destructive">{error}</div>
        </Section>
      )}
      {gff && (
        <Section title="GFF Fields">
          <GFFFieldsView struct={gff.RootNode} editing={editable && !playMode ? {
            changed: () => {
              session.editedResources.set(key, { resref: archiveEntry.resRef, type: archiveEntry.resType, gff });
              session.revision++;
            },
          } : undefined} />
        </Section>
      )}
      {!isGff && !loading && !error && (
        <Section title="Preview">
          <div className="px-3 py-2 text-[11px] text-muted-foreground">
            A preview for this resource type is not yet available.
          </div>
        </Section>
      )}
    </div>
  );
};
