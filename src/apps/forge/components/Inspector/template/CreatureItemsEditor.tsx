import { ResRefPickerButton } from "@/apps/forge/components/Project/ResourcePicker";
import React, { useEffect, useId, useState } from "react";
import * as KotOR from "@/KotOR";
import { CacheScope } from "@/enums/resource/CacheScope";
import { Button } from "@/apps/forge/ui/button";
import { resourceKey } from "@/apps/forge/module/moduleExport";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { overrideDirectory } from "@/apps/forge/module/roomAssets";
import { placementChoices } from "@/apps/forge/scene/sceneEditing";

type ItemList = "ItemList" | "Equip_ItemList";
const DT = KotOR.GFFDataType;
const Slots = KotOR.ModuleCreatureArmorSlot;
const equipmentSlots: [number, string][] = [
  [Slots.HEAD, "Head"], [Slots.ARMOR, "Body"], [Slots.ARMS, "Hands"], [Slots.BELT, "Belt"],
  [Slots.IMPLANT, "Implant"], [Slots.LEFTARMBAND, "Left Armband"], [Slots.RIGHTARMBAND, "Right Armband"],
  [Slots.RIGHTHAND, "Main Hand"], [Slots.LEFTHAND, "Off Hand"],
  [Slots.RIGHTHAND2, "Main Hand (Set 2)"], [Slots.LEFTHAND2, "Off Hand (Set 2)"],
  [Slots.HIDE, "Creature Hide"], [Slots.CLAW1, "Natural Weapon 1"],
  [Slots.CLAW2, "Natural Weapon 2"], [Slots.CLAW3, "Natural Weapon 3"],
];
const slotNames = new Map(equipmentSlots);
const control = "h-7 min-w-0 rounded border border-border bg-background px-1.5 text-xs focus:border-primary";

export function isCreatureItemList(field: string): field is ItemList {
  return field === "ItemList" || field === "Equip_ItemList";
}

export function CreatureItemsEditor({ root, name, onEdited }: {
  root: KotOR.GFFStruct; name: ItemList; onEdited?: () => void;
}) {
  const [, revise] = useState(0);
  const [choices, setChoices] = useState<string[]>([]);
  const [overrides, setOverrides] = useState(new Map<string, string>());
  const [value, setValue] = useState("");
  const [slot, setSlot] = useState(Slots.RIGHTHAND);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suggestionsId = useId();
  const equipment = name === "Equip_ItemList";
  const refField = equipment ? "EquippedRes" : "InventoryRes";
  const list = root.getFieldByLabel(name);
  const rows = list?.getChildStructs() ?? [];
  const resref = value.trim().toLowerCase();
  const valid = /^[a-z0-9_]{1,16}$/.test(resref);
  const session = ModuleSession.current;

  useEffect(() => {
    let active = true;
    const load = async () => {
      const items = new Set((await placementChoices("item")).map(name => name.toLowerCase()));
      const paths = new Map<string, string>();
      const directory = await overrideDirectory().catch((): undefined => undefined);
      if (directory) {
        const files = await KotOR.GameFileSystem.readdir(directory).catch(() => [] as string[]);
        for (const file of files) {
          const basename = file.split(/[\\/]/).pop() ?? "";
          const match = /^([a-z0-9_]{1,16})\.uti$/i.exec(basename);
          if (match) {
            const name = match[1].toLowerCase();
            items.add(name);
            paths.set(name, `${directory}/${basename}`);
          }
        }
      }
      for (const item of session?.editedResources.values() ?? []) {
        if (item.type === KotOR.ResourceTypes.uti) items.add(item.resref);
      }
      if (active) {
        setChoices([...items].sort());
        setOverrides(paths);
      }
    };
    void load().catch(error => console.warn("Could not list character items", error));
    return () => { active = false; };
  }, [session]);

  const commit = () => { revise(n => n + 1); onEdited?.(); };
  const addItem = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const type = KotOR.ResourceTypes.uti;
      const edited = session?.editedResources.get(resourceKey(resref, type));
      const override = overrides.get(resref);
      const bytes = override ? await KotOR.GameFileSystem.readFile(override) : edited ? edited.gff.getExportBuffer() :
        await KotOR.ResourceLoader.loadResource(type, resref).catch((): undefined => undefined);
      if (!bytes?.length) {
        setError(`Item template "${resref}" could not be loaded.`);
        return;
      }
      if (ModuleSession.current !== session) return;
      if (override) KotOR.ResourceLoader.setCache(CacheScope.OVERRIDE, type, resref, bytes);
      const itemList = root.getFieldByLabel(name) ?? root.addField(new KotOR.GFFField(DT.LIST, name));
      const entries = itemList.getChildStructs();
      const existing = equipment ? entries.findIndex(row => row.type === slot) : -1;
      const row = new KotOR.GFFStruct(equipment ? slot : entries.length);
      row.addField(new KotOR.GFFField(DT.RESREF, refField, resref));
      if (equipment && existing >= 0) {
        const previous = entries[existing];
        if (previous.hasField(refField)) {
          previous.getFieldByLabel(refField).setValue(resref);
        } else {
          entries.splice(existing, 1, row);
        }
      } else {
        if (!equipment) {
          const posY = Math.max(-1, ...entries.map(entry =>
            Number((entry.getFieldByLabel("Repos_Posy") ?? entry.getFieldByLabel("Repos_PosY"))?.getValue() ?? -1))) + 1;
          if (posY > 65535) throw new Error("No free inventory position.");
          row.addField(new KotOR.GFFField(DT.WORD, "Repos_PosX", 0));
          row.addField(new KotOR.GFFField(DT.WORD, "Repos_Posy", posY));
        }
        itemList.addChildStruct(row);
      }
      setValue("");
      commit();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return <div className="grid gap-2 px-3 py-2 text-xs">
    {!rows.length && <p className="text-muted-foreground">{equipment ? "No equipped items" : "No inventory items"}</p>}
    {rows.map(row => {
      const ref = row.getFieldByLabel(refField)?.getValue();
      const itemName = ref || row.getFieldByLabel("LocalizedName")?.getCExoLocString()?.getValue() || "Embedded item";
      const slotName = equipment ? slotNames.get(row.type) ?? `Slot #${row.type}` : undefined;
      return <div key={row.uuid} className="grid gap-1 rounded border border-border p-2">
        <div className="flex min-w-0 items-center justify-between gap-1">
          <span className="truncate" title={itemName}>{slotName ? `${slotName} · ${itemName}` : itemName}</span>
          <Button type="button" size="sm" variant="ghost" disabled={busy}
            aria-label={equipment ? `Unequip ${slotName}` : `Remove ${itemName}`}
            onClick={() => { list?.removeChildStruct(row); commit(); }}>{equipment ? "Unequip" : "Remove"}</Button>
        </div>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={!!row.getFieldByLabel("Dropable")?.getValue()} disabled={busy}
            onChange={event => {
              const checked = event.currentTarget.checked ? 1 : 0;
              const field = row.getFieldByLabel("Dropable") ?? row.addField(new KotOR.GFFField(DT.BYTE, "Dropable"));
              field.setValue(checked);
              commit();
            }} />
          Droppable
        </label>
      </div>;
    })}
    {equipment && <select className={control} aria-label="Equipment slot" value={slot} disabled={busy}
      onChange={event => setSlot(Number(event.currentTarget.value))}>
      {equipmentSlots.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>}
    <div className="flex gap-1">
      <input className={control + " flex-1"} type="text" value={value} list={suggestionsId} maxLength={16}
        aria-label={equipment ? "Equipment item resref" : "Inventory item resref"} placeholder="Item resource name"
        spellCheck={false} disabled={busy} onChange={event => { setValue(event.currentTarget.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void addItem(); } }} />
      <ResRefPickerButton field="Item" value={value} extensions={["uti"]} onSelect={setValue} disabled={busy} />
      <datalist id={suggestionsId}>
        {choices.filter(item => item.includes(resref)).slice(0, 60).map(item => <option key={item} value={item} />)}
      </datalist>
      <Button type="button" size="sm" variant="outline" disabled={!valid || busy} onClick={() => void addItem()}>
        {equipment ? "Equip Item" : "Add Item"}
      </Button>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
