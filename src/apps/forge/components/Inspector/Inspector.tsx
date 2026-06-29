import React, { useState } from "react";
import { ChevronDown, ChevronRight, FileText, Box, Image, Layers } from "lucide-react";
import { cn } from "@/apps/forge/ui/lib/utils";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { GFFFieldsView } from "@/apps/forge/components/Inspector/GFFFieldsView";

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
  const moduleData = useForgeStore((s) => s.moduleData);

  if (!selection) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
        Select an object, template, or resource to inspect it.
      </div>
    );
  }

  const session = ModuleSession.current;

  // --- Module-level selection (.ifo / .are) ---
  if (selection.kind === "module") {
    const ifo = session?.getModuleGFF("ifo");
    const are = session?.getModuleGFF("are");
    const data = moduleData;
    return (
      <div className="h-full overflow-auto forge-scroll">
        <Header icon={<Layers className="h-4 w-4" />} title={selection.label || "Module"} subtitle="Module" />
        {(ifo || are) ? (
          <>
            {ifo && (
              <Section title="Module Info (.ifo)">
                <GFFFieldsView struct={ifo.RootNode} />
              </Section>
            )}
            {are && (
              <Section title="Area (.are)" defaultOpen={false}>
                <GFFFieldsView struct={are.RootNode} />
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
        {struct ? (
          <Section title={`${type} instance (GIT)`}>
            <GFFFieldsView struct={struct} />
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
