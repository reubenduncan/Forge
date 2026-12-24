import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/apps/forge/ui/button";
import { insertFootprintVertex, moveFootprintVertex, removeFootprintVertex, type EditableFootprint } from "@/apps/forge/scene/footprintGeometry";
import { useSceneHistory } from "@/apps/forge/scene/useSceneHistory";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { cn } from "@/apps/forge/ui/lib/utils";

export function FootprintGeometryInspector({ footprint }: { footprint: EditableFootprint }) {
  useSceneHistory();
  const edit = useForgeStore(state => state.footprintGeometryEdit);
  const setEdit = useForgeStore(state => state.setFootprintGeometryEdit);
  const busy = useForgeStore(state => state.projectBusy);
  const editing = edit?.uuid === footprint.uuid;

  return <div className="grid gap-2 px-3 py-2 text-xs">
    <Button type="button" size="sm" variant={editing ? "secondary" : "outline"} disabled={busy}
      aria-pressed={editing} onClick={() => setEdit(editing ? null : { uuid: footprint.uuid, vertex: -1 })}>
      {editing ? "Done Editing Footprint" : "Edit Footprint"}
    </Button>
    <p className="text-muted-foreground">Points are relative to the object’s position.</p>
    <div className="grid grid-cols-[1.6rem_repeat(3,minmax(0,1fr))_auto_auto] items-center gap-1">
      <span aria-hidden="true" />
      <span>X</span><span>Y</span><span>Z</span>
      <span aria-hidden="true" /><span aria-hidden="true" />
      {footprint.vertices.map((point, index) => (
        <React.Fragment key={index}>
          <button type="button" aria-label={`Select point ${index + 1}`} disabled={busy || !editing}
            aria-pressed={editing && edit.vertex === index}
            className={cn("h-6 rounded text-center", editing && edit.vertex === index && "bg-accent text-accent-foreground")}
            onClick={() => setEdit({ uuid: footprint.uuid, vertex: index })}>{index + 1}</button>
          {(["x", "y", "z"] as const).map(axis => (
            <input key={`${axis}:${point[axis]}`} type="number" step="any" disabled={busy}
              aria-label={`Point ${index + 1} ${axis.toUpperCase()}`} defaultValue={point[axis]}
              className="h-6 min-w-0 rounded border border-border bg-background px-1"
              onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
              onBlur={event => {
                const input = event.currentTarget;
                const value = input.valueAsNumber;
                if (!Number.isFinite(value)) { input.value = String(point[axis]); return; }
                const position = footprint.vertices[index]?.clone();
                if (position) {
                  position[axis] = value;
                  moveFootprintVertex(footprint, index, position);
                }
              }} />
          ))}
          <Button type="button" size="icon-sm" variant="ghost" disabled={busy} className="size-6"
            aria-label={`Insert point after point ${index + 1}`} title="Insert a point at the next edge’s midpoint"
            onClick={() => insertFootprintVertex(footprint, index)}><Plus size={13} /></Button>
          <Button type="button" size="icon-sm" variant="ghost" disabled={busy || footprint.vertices.length <= 3}
            className="size-6 text-destructive" aria-label={`Remove point ${index + 1}`} title="Remove point"
            onClick={() => removeFootprintVertex(footprint, index)}><Trash2 size={13} /></Button>
        </React.Fragment>
      ))}
    </div>
  </div>;
}
