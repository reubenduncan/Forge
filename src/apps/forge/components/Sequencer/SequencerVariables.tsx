import { Plus, X } from "lucide-react";
import { Vector3 } from "three";
import React, { useEffect, useState } from "react";
import { Button } from "@/apps/forge/ui/button";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { formatPreviewValue, previewVariableId, type PreviewVariable, type PreviewVariableKind, type PreviewVariableValue } from "@/apps/forge/scene/scriptPreviewVariables";

const fieldClass = "h-6 w-full min-w-0 rounded border border-border bg-background px-1 text-xs";
const kinds = { boolean: "Boolean", number: "Number", string: "String", location: "Location" } as const;
const displayValue = (variable: PreviewVariable) =>
  variable.kind === "boolean" ? (variable.value ? "True" : "False") : formatPreviewValue(variable.value);

function defaultValue(kind: PreviewVariableKind): PreviewVariableValue {
  if (kind === "location") return { position: new Vector3(), bearing: 0 };
  return kind === "string" ? "" : 0;
}

function parseValue(kind: PreviewVariableKind, text: string): PreviewVariableValue | undefined {
  if (kind === "string") return text;
  if (kind === "number") {
    return /^-?\d+$/.test(text.trim()) && Number.isSafeInteger(Number(text)) ? Number(text) : undefined;
  }
  const coordinates = text.split(",").map(part => part.trim() ? Number(part) : NaN);
  if (coordinates.length < 3 || coordinates.length > 4 || !coordinates.every(Number.isFinite)) return undefined;
  const [x, y, z, bearing = 0] = coordinates;
  return { position: new Vector3(x, y, z), bearing };
}

function CellInput({ label, value, disabled, placeholder, onSave }: {
  label: string; value: string; disabled: boolean; placeholder?: string;
  onSave: (value: string) => string | undefined;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string>();
  useEffect(() => { setDraft(value); setError(undefined); }, [value]);

  return <>
    <input className={`${fieldClass} aria-invalid:border-destructive`} aria-label={label}
      title={error ?? (draft || placeholder)} aria-invalid={!!error}
      placeholder={placeholder} disabled={disabled} value={draft}
      onChange={event => { setDraft(event.target.value); setError(undefined); }}
      onBlur={() => { if (draft !== value) setError(onSave(draft)); }}
      onKeyDown={event => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") { setDraft(value); setError(undefined); }
      }} />
    {error && <span role="alert" className="block break-words text-destructive">{error}</span>}
  </>;
}

export function SequencerVariables({ selected, seeds, values, disabled, onChange, showLocals = true }: {
  selected?: ForgeGameObject;
  showLocals?: boolean;
  seeds: PreviewVariable[];
  values: PreviewVariable[];
  disabled: boolean;
  onChange: (seeds: PreviewVariable[]) => void;
}) {
  const [hiddenResults, setHiddenResults] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (disabled) { setHiddenResults([]); setError(""); }
  }, [disabled]);

  const seedMap = new Map(seeds.map(variable => [previewVariableId(variable), variable]));
  const runMap = new Map(values.map(variable => [previewVariableId(variable), variable]));
  const visible = new Map([
    ...[...runMap].filter(([id]) => !hiddenResults.includes(id)),
    ...seedMap,
  ]);
  const hide = (id: string) => { if (runMap.has(id)) setHiddenResults(current => [...current, id]); };

  const save = (id: string, next: PreviewVariable) => {
    const nextId = previewVariableId(next);
    if (nextId !== id && visible.has(nextId)) return "This variable already exists.";
    if (nextId !== id) hide(id);
    const index = seeds.findIndex(seed => previewVariableId(seed) === id);
    onChange(index < 0 ? [...seeds, next] : seeds.map((seed, i) => i === index ? next : seed));
    return undefined;
  };

  const add = (local: boolean) => {
    const object = local ? selected : undefined;
    if (local && !object) return;
    const variable: PreviewVariable = { object, kind: "boolean", key: local ? "0" : "new_global", value: 0 };
    for (let index = 1; visible.has(previewVariableId(variable)); index++) {
      variable.key = local ? String(index) : `new_global_${index + 1}`;
    }
    onChange([...seeds, variable]);
    setError("");
  };

  return <div className="grid min-w-0 gap-3">
    {(showLocals ? [false, true] : [false]).map(local => {
      const label = local ? "Local variables" : "Global variables";
      const rows = [...visible].filter(([, variable]) => local ? !!selected && variable.object === selected : !variable.object);
      return <section key={label} aria-label={label} className="grid min-w-0 gap-1">
        <div className="flex items-center justify-between gap-1">
          <h4 className="font-semibold">{label}</h4>
          <Button type="button" size="icon-sm" variant="ghost" className="size-6"
            title={local ? "Add local variable" : "Add global variable"}
            aria-label={local ? "Add local variable" : "Add global variable"}
            disabled={disabled || (local && !selected)} onClick={() => add(local)}><Plus /></Button>
        </div>
          <table aria-label={label} className="w-full min-w-0 table-fixed text-left [&_td]:px-0.5 [&_th]:px-0.5">
            <thead><tr>
              <th className={local ? "w-[20%]" : "w-[30%]"}>{local ? "Slot" : "Name"}</th>
              <th className="w-[31%]">Type</th><th>Value</th><th className="w-6" />
            </tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan={4} className="py-1 text-muted-foreground">{local && !selected ? "Select a scene object." : `No ${label.toLowerCase()}.`}</td></tr>}
              {rows.map(([id, variable]) => {
                const latest = runMap.get(id);
                const change = (next: PreviewVariable) => {
                  const error = save(id, next);
                  setError(error ?? "");
                  return error;
                };
                return <tr key={id} className="border-t border-border align-top [&_td]:py-1">
                  <td><CellInput label={local ? `Local slot ${variable.key}` : `Global name ${variable.key}`}
                    value={variable.key} disabled={disabled} onSave={text => {
                      const key = text.trim();
                      if (!key) return "Enter a name or slot.";
                      if (local && (!/^\d+$/.test(key) || !Number.isSafeInteger(Number(key)))) return "Enter a nonnegative slot.";
                      return change({ ...variable, key: local ? String(Number(key)) : key });
                    }} /></td>
                  <td>
                    <select className={fieldClass} aria-label={`Type for ${variable.key}`} disabled={disabled} value={variable.kind}
                      onChange={event => {
                        const kind = event.target.value as PreviewVariableKind;
                        change({ ...variable, kind, value: defaultValue(kind) });
                      }}>
                      {Object.entries(kinds).filter(([kind]) => !local || kind === "boolean" || kind === "number")
                        .map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                    </select>
                  </td>
                  <td>
                    {variable.kind === "boolean" ? <select className={fieldClass} aria-label={`Value for ${variable.key}`}
                      disabled={disabled} value={variable.value ? "true" : "false"}
                      onChange={event => change({ ...variable, value: Number(event.target.value === "true") })}>
                      <option value="false">False</option><option value="true">True</option>
                    </select> : <CellInput label={`Value for ${variable.key}`} disabled={disabled} value={displayValue(variable)}
                      placeholder={variable.kind === "location" ? "X, Y, Z, bearing" : undefined} onSave={text => {
                        const value = parseValue(variable.kind, text);
                        if (value === undefined) return variable.kind === "location" ? "Enter X, Y, Z and optional bearing." : "Enter a whole number.";
                        return change({ ...variable, value });
                      }} />}
                    {latest && <span className="block break-words text-muted-foreground">Run {displayValue(latest)}</span>}
                  </td>
                  <td><Button type="button" size="icon-sm" variant="ghost" className="size-6" disabled={disabled}
                    aria-label={`Remove ${variable.key}`} title="Remove variable" onClick={() => {
                      hide(id);
                      onChange(seeds.filter(seed => previewVariableId(seed) !== id));
                      setError("");
                    }}><X /></Button></td>
                </tr>;
              })}
            </tbody>
          </table>
      </section>;
    })}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
