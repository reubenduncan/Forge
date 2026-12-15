import React, { useEffect, useState } from "react";
import * as KotOR from "@/KotOR";
import { Button } from "@/apps/forge/ui/button";

const DT = KotOR.GFFDataType;
type ListName = "ClassList" | "FeatList" | "SkillList" | "SpecAbilityList" | "KnownList0";
type Option = { id: number; label: string };

interface NumberDef {
  field: string;
  label: string;
  type: number;
  min?: number;
  max: number;
  initial: number;
}

interface ListDef {
  table: string;
  label: string;
  id: string;
  idType: number;
  structType: number;
  fields: NumberDef[];
  allowDuplicates?: boolean;
}

const lists: Record<Exclude<ListName, "SkillList">, ListDef> = {
  ClassList: {
    table: "classes", label: "Class", id: "Class", idType: DT.INT, structType: 2,
    fields: [{ field: "ClassLevel", label: "Level", type: DT.SHORT, min: 1, max: 32767, initial: 1 }],
  },
  FeatList: { table: "feat", label: "Feat", id: "Feat", idType: DT.WORD, structType: 1, fields: [] },
  SpecAbilityList: {
    table: "spells", label: "Ability", id: "Spell", idType: DT.WORD, structType: 4, allowDuplicates: true,
    fields: [
      { field: "SpellCasterLevel", label: "Caster Level", type: DT.BYTE, max: 255, initial: 1 },
      { field: "SpellFlags", label: "Flags", type: DT.BYTE, max: 255, initial: 0 },
    ],
  },
  KnownList0: {
    table: "spells", label: "Power", id: "Spell", idType: DT.WORD, structType: 3,
    fields: [
      { field: "SpellMetaMagic", label: "Metamagic", type: DT.BYTE, max: 255, initial: 0 },
      { field: "SpellFlags", label: "Flags", type: DT.BYTE, max: 255, initial: 0 },
    ],
  },
};

const skillNames = ["Computer Use", "Demolitions", "Stealth", "Awareness", "Persuade", "Repair", "Security", "Treat Injury"];
const rank: NumberDef = { field: "Rank", label: "Rank", type: DT.BYTE, max: 255, initial: 0 };
const control = "h-7 min-w-0 rounded border border-border bg-background px-1.5 text-xs focus:border-primary";

export function isCreatureList(field: string): field is ListName {
  return field === "SkillList" || Object.hasOwn(lists, field);
}

function useOptions(table: string) {
  const [options, setOptions] = useState<Option[]>([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const bytes = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes["2da"], table);
        const data = new KotOR.TwoDAObject(bytes);
        const entries: Option[] = [];
        for (const row of Object.values(data.rows as Record<string, { label?: string; name?: string | number; __index: number }>)) {
          const label = String(row.label ?? "").trim();
          if (!label || label === "****") continue;
          const strref = Number(row.name);
          const text = Number.isInteger(strref) && strref >= 0 && row.name !== ""
            ? KotOR.TLKManager.GetStringById(strref)?.Value?.trim() : undefined;
          entries.push({ id: row.__index, label: text || label });
        }
        if (active) setOptions(entries);
      } catch {
        if (active) setOptions([]);
      }
    };
    void load();
    return () => { active = false; };
  }, [table]);
  return options;
}

function listField(root: KotOR.GFFStruct, label: ListName) {
  return root.getFieldByLabel(label) ?? root.addField(new KotOR.GFFField(DT.LIST, label));
}

function setNumber(row: KotOR.GFFStruct, def: NumberDef, value: number) {
  const field = row.getFieldByLabel(def.field);
  if (field) field.setValue(value);
  else row.addField(new KotOR.GFFField(def.type, def.field, value));
}

function IntegerInput({ label, value, min = 0, max, onCommit }: {
  label: string; value: number; min?: number; max: number; onCommit: (value: number) => void;
}) {
  return <input key={value} className={control + " w-20"} type="number" aria-label={label}
    min={min} max={max} step={1} defaultValue={value}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
    onBlur={event => {
      const input = event.currentTarget;
      const entered = input.valueAsNumber;
      if (!Number.isInteger(entered) || entered < min || entered > max) {
        input.value = String(value);
      } else if (entered !== value) {
        onCommit(entered);
      }
    }} />;
}

function AddEntry({ def, options, used, onAdd }: {
  def: ListDef; options: Option[]; used: Set<number>; onAdd: (value: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const limit = def.idType === DT.INT ? 2147483647 : 65535;
  const search = query.trim().toLowerCase();
  const numeric = /^\d+$/.test(search) ? Number(search) : undefined;
  const available = (id: number) => id >= 0 && id <= limit && (def.allowDuplicates || !used.has(id));
  const matches = options.filter(({ id, label }) => available(id) &&
    (numeric === undefined ? label.toLowerCase().includes(search) : id === numeric));
  const choice = selected !== "" ? Number(selected) : matches[0]?.id ?? numeric;
  return <div className="grid gap-1">
    <input className={control} type="search" aria-label={`Find ${def.label}`}
      placeholder={`Find ${def.label.toLowerCase()} by name or ID`} value={query}
      onChange={event => { setQuery(event.currentTarget.value); setSelected(""); }} />
    <div className="flex gap-1">
      <select className={control + " flex-1"} aria-label={`${def.label} to add`} value={choice ?? ""}
        onChange={event => setSelected(event.currentTarget.value)}>
        {matches.length ? matches.map(({ id, label }) => <option key={id} value={id}>{label} [#{id}]</option>) :
          <option value={numeric ?? ""}>{numeric !== undefined && available(numeric) ? `ID #${numeric}` : "No matching entries"}</option>}
      </select>
      <Button type="button" size="sm" variant="outline" disabled={choice === undefined || !available(choice)}
        onClick={() => { if (choice !== undefined && available(choice)) { onAdd(choice); setSelected(""); setQuery(""); } }}>
        Add {def.label}
      </Button>
    </div>
  </div>;
}

function Entries({ root, name, options, onChange }: {
  root: KotOR.GFFStruct; name: Exclude<ListName, "SkillList">; options: Option[]; onChange: () => void;
}) {
  const def = lists[name];
  const field = root.getFieldByLabel(name);
  const rows = field?.getChildStructs() ?? [];
  const used = new Set(rows.map(row => Number(row.getFieldByLabel(def.id)?.getValue())));
  return <div className="grid gap-2 px-3 py-2 text-xs">
    {rows.map(row => {
      const id = Number(row.getFieldByLabel(def.id)?.getValue());
      const label = options.find(option => option.id === id)?.label ?? `${def.label} #${id}`;
      return <div key={row.uuid} className="grid gap-1 rounded border border-border p-2">
        <div className="flex min-w-0 items-center justify-between gap-1">
          {name === "ClassList" && options.length ? (
            <select className={control + " flex-1"} aria-label={`Class for ${label}`} value={id}
              onChange={event => {
                row.getFieldByLabel(def.id)?.setValue(Number(event.currentTarget.value));
                onChange();
              }}>
              {!options.some(option => option.id === id) && <option value={id}>{label}</option>}
              {options.filter(option => option.id === id || !used.has(option.id)).map(option =>
                <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          ) : <span className="truncate" title={`${label} [#${id}]`}>{label}</span>}
          <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${label}`}
            onClick={() => { field?.removeChildStruct(row); onChange(); }}>Remove</Button>
        </div>
        {def.fields.map(number => <label key={number.field} className="flex items-center justify-between gap-1">
          {number.label}
          <IntegerInput label={`${label} ${number.label}`} value={Number(row.getFieldByLabel(number.field)?.getValue() ?? number.initial)}
            min={number.min} max={row.getFieldByLabel(number.field)?.getType() === DT.BYTE ? Math.min(255, number.max) : number.max} onCommit={value => { setNumber(row, number, value); onChange(); }} />
        </label>)}
        {name === "ClassList" && <details>
          <summary className="cursor-pointer">Known Force Powers</summary>
          <KnownPowers root={row} onChange={onChange} />
        </details>}
      </div>;
    })}
    <AddEntry def={def} options={options} used={used} onAdd={id => {
      const row = new KotOR.GFFStruct(def.structType);
      row.addField(new KotOR.GFFField(def.idType, def.id, id));
      for (const number of def.fields) setNumber(row, number, number.initial);
      if (name === "ClassList") listField(row, "KnownList0");
      listField(root, name).addChildStruct(row);
      onChange();
    }} />
  </div>;
}

function KnownPowers({ root, onChange }: { root: KotOR.GFFStruct; onChange: () => void }) {
  return <Entries root={root} name="KnownList0" options={useOptions("spells")} onChange={onChange} />;
}

export function CreatureListEditor({ root, name, onEdited }: {
  root: KotOR.GFFStruct; name: ListName; onEdited?: () => void;
}) {
  const [, revise] = useState(0);
  const options = useOptions(name === "SkillList" ? "skills" : lists[name].table);
  const onChange = () => { revise(n => n + 1); onEdited?.(); };
  if (name !== "SkillList") return <Entries root={root} name={name} options={options} onChange={onChange} />;

  const rows = root.getFieldByLabel(name)?.getChildStructs() ?? [];
  const count = Math.max(skillNames.length, rows.length, ...options.map(({ id }) => id + 1));
  return <div className="grid gap-1 px-3 py-2 text-xs">
    {Array.from({ length: count }, (_, index) => {
      const skill = options.find(option => option.id === index)?.label ?? skillNames[index] ?? `Skill #${index}`;
      return <label key={index} className="flex items-center justify-between gap-1">
        {skill}
        <IntegerInput label={`${skill} rank`} value={Number(rows[index]?.getFieldByLabel("Rank")?.getValue() ?? 0)}
          max={rank.max} onCommit={value => {
            const list = listField(root, name);
            const slots = list.getChildStructs();
            while (slots.length < Math.max(skillNames.length, index + 1)) {
              const row = new KotOR.GFFStruct(0);
              setNumber(row, rank, 0);
              list.addChildStruct(row);
            }
            setNumber(slots[index], rank, value);
            onChange();
          }} />
      </label>;
    })}
  </div>;
}
