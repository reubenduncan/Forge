import React, { useState } from "react";
import { applyBlenderExport, reopenBlenderExchange, type BlenderExchange } from "@/apps/forge/module/roomBlender";
import { Button } from "@/apps/forge/ui/button";

export function BlenderReload({ exchange, onClose, onReloaded }: {
  exchange: BlenderExchange;
  onClose: () => void;
  onReloaded?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  return (
    <div className="grid gap-2">
      <p>In Blender, select the model root and use <strong>Forge → Export Room to Forge</strong> in the 3D sidebar.</p>
      <p className="break-all text-muted-foreground">{exchange.directory}</p>
      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" disabled={busy} onClick={async () => {
          setBusy(true);
          setError("");
          setStatus("");
          try {
            if (await applyBlenderExport(exchange)) {
              setStatus(exchange.assetOnly ? "Room asset saved to the project." : "Room reloaded. Save or build the module to include these changes.");
              onReloaded?.();
            } else {
              setStatus("No new export yet. Export the room from Blender, then try again.");
            }
          } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
          } finally {
            setBusy(false);
          }
        }}>{exchange.assetOnly ? "Save Room Asset" : exchange.room ? "Reload from Blender" : "Add Exported Room"}</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={async () => {
          setError("");
          setBusy(true);
          try {
            await reopenBlenderExchange(exchange);
          } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
          } finally {
            setBusy(false);
          }
        }}>Reopen Blender</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Close Exchange</Button>
      </div>
      {status && <p role="status" className="text-muted-foreground">{status}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  );
}
