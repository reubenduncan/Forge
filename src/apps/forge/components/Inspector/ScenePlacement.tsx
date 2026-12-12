import React, { useEffect, useState } from "react";
import { addSceneObject, placementChoices, type PlacementType } from "@/apps/forge/scene/sceneEditing";
import { Button } from "@/apps/forge/ui/button";

export function ScenePlacement({ roomsOnly = false, onAdded }: { roomsOnly?: boolean; onAdded?: () => void } = {}) {
  const [type, setType] = useState<PlacementType>(roomsOnly ? "room" : "creature");
  const [resref, setResref] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    setChoices([]);
    placementChoices(type).then(names => { if (current) setChoices(names); })
      .catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [type]);
  return <form className="grid gap-2 p-3 text-xs" onSubmit={async event => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await addSceneObject(type, resref);
      setResref("");
      onAdded?.();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }}>
    {!roomsOnly && <select aria-label="Object type" className="rounded border border-border bg-background p-1"
      value={type} disabled={busy} onChange={event => {
        setType(event.currentTarget.value as PlacementType);
        setResref("");
        setError("");
      }}>
      <option value="creature">Character</option>
      <option value="placeable">Placeable</option>
      <option value="door">Door</option>
      <option value="waypoint">Waypoint</option>
      <option value="sound">Sound</option>
      <option value="trigger">Trigger</option>
      <option value="encounter">Encounter</option>
      <option value="store">Store</option>
      <option value="room">Room</option>
    </select>}
    <input aria-label="Resource name" className="rounded border border-border bg-background p-1"
      list="forge-placement-resources" placeholder="Resource name" maxLength={16}
      value={resref} disabled={busy} onChange={event => setResref(event.currentTarget.value)} />
    <datalist id="forge-placement-resources">
      {choices.map(name => <option key={name} value={name} />)}
    </datalist>
    <Button size="sm" disabled={busy || !resref.trim()}>{busy ? "Loading…" : "Add to Scene"}</Button>
    {error && <div role="alert" className="text-destructive">{error}</div>}
  </form>;
}
