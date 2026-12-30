import React, { useState } from "react";
import { Button } from "@/apps/forge/ui/button";
import { Label } from "@/apps/forge/ui/label";

export function ApiKeyField({ id, label, configured, save }: {
  id: string;
  label: string;
  configured: boolean;
  save: (key: string) => Promise<{ configured: boolean; persistent: boolean }>;
}) {
  const [value, setValue] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  async function update(key: string) {
    setSaving(true);
    try {
      const result = await save(key);
      setValue("");
      setStatus(result.configured ? (result.persistent ? "Key saved." : "Key set for this session.") : "Key removed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <div className="flex flex-wrap gap-2">
      <input id={id} type="password" autoComplete="off" spellCheck={false}
        className="min-w-32 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
        placeholder={configured ? "Key configured" : "Enter API key"}
        value={value} onChange={event => setValue(event.currentTarget.value)} />
      <Button type="button" disabled={saving || !value.trim()} onClick={() => void update(value)}>Save Key</Button>
      {configured && <Button type="button" variant="outline" disabled={saving}
        onClick={() => void update("")}>Remove</Button>}
    </div>
    {status && <p role="status" className="text-xs text-muted-foreground">{status}</p>}
  </div>;
}
