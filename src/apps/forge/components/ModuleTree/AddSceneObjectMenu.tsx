import { createModuleDialogue } from "@/apps/forge/components/Dialogue/dialogueSource";
import * as KotOR from "@/apps/forge/KotOR";
import { openRoomInBlender, type BlenderExchange } from "@/apps/forge/module/roomBlender";
import { BlenderReload } from "@/apps/forge/components/Inspector/BlenderReload";
import React, { useState } from "react";
import { MessageSquare, Plus } from "lucide-react";
import { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";
import { COMPONENT_GROUPS } from "@/apps/forge/module/moduleTypes";
import { ScenePlacement } from "@/apps/forge/components/Inspector/ScenePlacement";
import { addSceneObject } from "@/apps/forge/scene/sceneEditing";
import { Button } from "@/apps/forge/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/apps/forge/ui/dropdown-menu";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

interface AddSceneObjectMenuProps {
  ready: boolean;
  children: (action: React.ReactNode, details: React.ReactNode) => React.ReactNode;
}

export function AddSceneObjectMenu({ ready, children }: AddSceneObjectMenuProps) {
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [exchange, setExchange] = useState<BlenderExchange>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const playMode = useForgeStore(state => state.playMode);
  return children(
    ready && (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" className="h-6 gap-1 px-2 [&_svg]:size-3" disabled={busy || playMode}><Plus /> Add</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => {
            setError("");
            setRoomsOpen(false);
            try {
              createModuleDialogue();
            } catch (error) {
              setError(error instanceof Error ? error.message : String(error));
            }
          }}>
            <MessageSquare />
            New Dialogue
          </DropdownMenuItem>
          {KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON && (
            <DropdownMenuItem disabled={!!exchange} onSelect={async () => {
              setError("");
              setRoomsOpen(false);
              setBusy(true);
              try {
                setExchange(await openRoomInBlender());
              } catch (error) {
                setError(error instanceof Error ? error.message : String(error));
              } finally {
                setBusy(false);
              }
            }}>
              <Plus />
              New Room in Blender…
            </DropdownMenuItem>
          )}
          {COMPONENT_GROUPS.map(({type}) => {
            const Icon = MODULE_COMPONENT_ICONS[type];
            return <DropdownMenuItem key={type} onSelect={async () => {
              setError("");
              setRoomsOpen(type === "room");
              if (type === "room") return;
              setBusy(true);
              try {
                await addSceneObject(type);
              } catch (error) {
                setError(String(error));
              } finally {
                setBusy(false);
              }
            }}>
              <Icon />
              {type === "room" ? "Room from Model…" : type === "creature" ? "New Character" :
                `New ${type[0].toUpperCase()}${type.slice(1)}`}
            </DropdownMenuItem>;
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    ready && <>
      {exchange && !playMode && <div className="px-2 py-2 text-xs">
        <BlenderReload exchange={exchange} onClose={() => setExchange(undefined)} onReloaded={() => setExchange(undefined)} />
      </div>}
      {roomsOpen && !playMode && <ScenePlacement roomsOnly onAdded={() => setRoomsOpen(false)} />}
      {error && <p role="alert" className="px-2 py-1 text-xs text-destructive">{error}</p>}
    </>
  );
}
