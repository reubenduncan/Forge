import { BlenderReload } from "./BlenderReload";
import React, { useState } from "react";
import * as KotOR from "@/apps/forge/KotOR";
import type { ForgeRoom } from "@/apps/forge/module-editor/ForgeRoom";
import { Button } from "@/apps/forge/ui/button";
import { beginTransformEdit, syncSceneTransform } from "@/apps/forge/scene/sceneEditing";
import { nearestRoomSeam } from "@/apps/forge/module/roomConnections";
import { blenderExchanges, openRoomInBlender } from "@/apps/forge/module/roomBlender";

export function RoomGeometry({ room }: { room: ForgeRoom }) {
  const [neighbour, setNeighbour] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [exchange, setExchange] = useState(() => blenderExchanges.get(room));
  const desktop = KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;
  const neighbours = room.area.rooms.filter(candidate => candidate !== room);

  function snap() {
    const target = neighbours.find(candidate => candidate.uuid === neighbour);
    if (!target) return;
    const offset = nearestRoomSeam(room, target);
    if (!offset) {
      setStatus("These rooms have no matching open walkmesh edges.");
      return;
    }
    const finish = beginTransformEdit(room, "translate");
    room.position.add(offset);
    syncSceneTransform(room, true, false);
    finish?.();
    setStatus(`Aligned to ${target.roomName}. The module build will connect matching edges.`);
  }

  return <div className="grid gap-2 p-3 text-xs">
    <label className="grid gap-1">
      Connect to room
      <select className="rounded border border-border bg-background p-1" value={neighbour}
        onChange={event => setNeighbour(event.currentTarget.value)}>
        <option value="">Choose a room</option>
        {neighbours.map(candidate => <option key={candidate.uuid} value={candidate.uuid}>{candidate.roomName}</option>)}
      </select>
    </label>
    <Button variant="outline" size="sm" disabled={!neighbour} onClick={snap}>Snap Matching Walkmesh Edges</Button>
    {desktop && <Button variant="outline" size="sm" disabled={busy || !!exchange} onClick={async () => {
      setBusy(true);
      setStatus("");
      try {
        const next = await openRoomInBlender(room);
        if (next) setExchange(next);
      } catch (error) {
        setStatus(String(error));
      } finally {
        setBusy(false);
      }
    }}>{busy ? "Preparing room…" : "Open in Blender…"}</Button>}
    {exchange && <BlenderReload exchange={exchange} onClose={() => {
      blenderExchanges.delete(room);
      setExchange(undefined);
    }} />}
    {status && <div role="status" className="text-muted-foreground">{status}</div>}
  </div>;
}
