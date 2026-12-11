import React, { useEffect, useReducer } from "react";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { beginTransformEdit, rotationAxes, syncSceneTransform } from "@/apps/forge/scene/sceneEditing";

export function SceneTransform({ object }: { object: ForgeGameObject }) {
  const [, render] = useReducer(n => n + 1, 0);
  useEffect(() => {
    object.addEventListener("onTransformEdited", render);
    return () => object.removeEventListener("onTransformEdited", render);
  }, [object]);

  const axes = rotationAxes(object);
  return <div className="grid grid-cols-3 gap-2 px-3 py-2">
    {(["position", "rotation"] as const).map(property => {
      const rotating = property === "rotation";
      const factor = rotating ? 180 / Math.PI : 1;
      const values = object[property];
      return (["x", "y", "z"] as const)
        .filter(axis => !rotating || axes.includes(axis))
        .map(axis => {
          const value = Number((values[axis] * factor).toFixed(5));
          return <label key={property + axis} className="min-w-0 text-xs">
            {rotating ? "Rotate" : "Position"} {axis.toUpperCase()}{rotating ? " °" : ""}
            <input
              key={value}
              className="w-full rounded border border-border bg-background px-1"
              type="number"
              step="any"
              defaultValue={value}
              onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
              onBlur={event => {
                const next = event.currentTarget.valueAsNumber;
                if (!Number.isFinite(next)) {
                  event.currentTarget.value = String(value);
                } else if (next !== value) {
                  const finish = beginTransformEdit(object, rotating ? "rotate" : "translate");
                  values[axis] = next / factor;
                  syncSceneTransform(object, !rotating, rotating);
                  finish?.();
                }
              }}
            />
          </label>;
        });
    })}
  </div>;
}
