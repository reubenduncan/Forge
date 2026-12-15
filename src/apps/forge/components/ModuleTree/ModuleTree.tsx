import { DialogueResourceMenu } from "./DialogueResourceMenu";
import { moduleDialogueSelection, useModuleDialogues } from "@/apps/forge/components/Dialogue/dialogueSource";
import { SceneObjectMenu } from "@/apps/forge/components/SceneView/SceneObjectMenu";
import { sceneObject } from "@/apps/forge/scene/sceneEditing";
import { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import React, { useEffect, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Loader2,
  Layers,
  MessageSquare,
} from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import {
  ComponentGroup,
  groupComponents,
} from "@/apps/forge/module/moduleTypes";
import { getModuleLoader } from "@/apps/forge/module/loader";

const ROW =
  "flex items-center gap-1 h-6 px-1 text-xs cursor-pointer select-none rounded-sm hover:bg-accent/60";

const GroupNode: React.FC<{ group: ComponentGroup }> = ({ group }) => {
  const [open, setOpen] = useState(false);
  const selection = useForgeStore((s) => s.selection);
  const setSelection = useForgeStore((s) => s.setSelection);
  const Icon = MODULE_COMPONENT_ICONS[group.type];

  return (
    <>
      <div
        className={cn(ROW, "font-medium")}
        style={{ paddingLeft: 20 }}
        onClick={() => setOpen(!open)}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{group.label}</span>
        <span className="ml-1 text-[10px] text-muted-foreground">
          {group.items.length}
        </span>
      </div>
      {open &&
        group.items.map((item) => {
          const selected = selection?.id === item.id;
          return (
            <SceneObjectMenu key={item.id} objectAt={() => sceneObject(item.type, item.index)}>
              <div
                className={cn(ROW, selected && "bg-accent text-accent-foreground")}
                style={{ paddingLeft: 44 }}
                title={item.resref || item.tag || item.label}
                onClick={() =>
                  setSelection({
                    kind: group.selectionKind,
                    id: item.id,
                    label: item.label,
                    data: { type: item.type, index: item.index },
                  })
                }
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                <span className="truncate">{item.label}</span>
              </div>
            </SceneObjectMenu>
          );
        })}
    </>
  );
};

/** Module component tree: top-level module entry + groups by template type. */
export const ModuleTree: React.FC = () => {
  const openModule = useForgeStore((s) => s.openModule);
  const selection = useForgeStore((s) => s.selection);
  const setSelection = useForgeStore((s) => s.setSelection);
  const setModuleData = useForgeStore((s) => s.setModuleData);

  const data = useForgeStore((s) => s.moduleData);
  const dialogues = useModuleDialogues();
  const [dialoguesOpen, setDialoguesOpen] = useState(true);
  useEffect(() => {
    if (selection?.id.startsWith("module-dlg:")) setDialoguesOpen(true);
  }, [selection]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ModuleSession.clear();
    if (!openModule) {
      setLoading(false);
      return;
    }
    const request = new AbortController();
    setLoading(true);
    setError(null);
    const loader = getModuleLoader();
    loader.load(openModule.path, openModule.name, openModule.container, request.signal, openModule.directoryHandle)
      .then((result) => {
        if (!request.signal.aborted) {
          setModuleData(result);
        }
      })
      .catch((e) => {
        console.error("ModuleTree: failed to load module", e);
        if (!request.signal.aborted) setError(e instanceof Error ? e.message : "Failed to load module.");
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => {
      request.abort();
    };
  }, [openModule]);

  if (!openModule) {
    return (
      <div className="p-3 text-xs text-muted-foreground">
        Open a .mod, .rim, or scene folder to load a module.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading module components…
      </div>
    );
  }

  if (error) {
    return <div className="p-3 text-xs text-destructive">{error}</div>;
  }

  if (!data) return null;

  const groups = groupComponents(data.components);
  const moduleSelected = selection?.kind === "module" && selection?.id === `module:${data.name}`;

  return (
    <div className="py-1">
      {/* Top-level module entry */}
      <div
        className={cn(ROW, "font-semibold", moduleSelected && "bg-accent text-accent-foreground")}
        style={{ paddingLeft: 8 }}
        onClick={() =>
          setSelection({
            kind: "module",
            id: `module:${data.name}`,
            label: data.displayName ?? data.name,
            data: { ifoResref: data.ifoResref, areResref: data.areResref, gitResref: data.gitResref },
          })
        }
      >
        <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="truncate">{data.displayName ?? data.name}</span>
      </div>

      {groups.map(group => <GroupNode key={group.type} group={group} />)}
      {dialogues.length > 0 && <button
        type="button"
        className={cn(ROW, "w-full pl-5 font-medium")}
        aria-expanded={dialoguesOpen}
        onClick={() => setDialoguesOpen(open => !open)}
      >
        {dialoguesOpen
          ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span>Dialogues</span>
        <span className="ml-1 text-[10px] text-muted-foreground">{dialogues.length}</span>
      </button>}
      {dialoguesOpen && dialogues.map(dialogue => (
        <DialogueResourceMenu key={dialogue.id} source={dialogue}>
          <button
            type="button"
            title={dialogue.name}
            className={cn(ROW, "w-full pl-11", selection?.id === dialogue.id && "bg-accent text-accent-foreground")}
            onClick={() => setSelection(moduleDialogueSelection(dialogue))}
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
            <span className="truncate">{dialogue.name}</span>
          </button>
        </DialogueResourceMenu>
      ))}
    </div>
  );
};
