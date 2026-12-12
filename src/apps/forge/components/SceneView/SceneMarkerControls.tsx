import React, { useState } from "react";
import { MODULE_COMPONENT_ICONS } from "@/apps/forge/module/componentIcons";
import { COMPONENT_GROUPS } from "@/apps/forge/module/moduleTypes";
import { readSceneMarkerSettings, writeSceneMarkerSettings } from "@/apps/forge/scene/sceneMarkerSettings";
import type { UI3DRenderer } from "@/apps/forge/UI3DRenderer";
import { Button } from "@/apps/forge/ui/button";

const types = COMPONENT_GROUPS;

export function SceneMarkerControls({ renderer }: { renderer: UI3DRenderer }) {
  const [settings, setSettings] = useState(readSceneMarkerSettings);
  return (
    <div
      role="group"
      aria-label="Scene markers"
      className="absolute right-2 top-2 z-10 flex max-w-[min(340px,calc(100%-1rem))] flex-wrap justify-end gap-0.5 rounded-md border border-border bg-panel p-1 shadow-sm"
    >
      {types.map(({ type, label }) => {
        const Icon = MODULE_COMPONENT_ICONS[type];
        return (
          <Button
            key={type}
            type="button"
            variant={settings[type] ? "secondary" : "ghost"}
            size="icon-sm"
            className={settings[type] ? "text-primary" : "text-muted-foreground"}
            aria-label={`${label} markers`}
            aria-pressed={settings[type]}
            title={`${settings[type] ? "Hide" : "Show"} ${label.toLowerCase()} markers`}
            onClick={() => {
              const next = { ...settings, [type]: !settings[type] };
              setSettings(next);
              renderer.setSceneMarkerVisibility(type, next[type]);
              writeSceneMarkerSettings(next);
            }}
          >
            <Icon />
          </Button>
        );
      })}
    </div>
  );
}
