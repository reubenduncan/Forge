import React, { createContext, useContext, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/apps/forge/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/apps/forge/ui/dialog";
import type { ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { extractGameResource, extractionOptions, type ExtractionFormat } from "@/apps/forge/helpers/gameResourceExtraction";

const ExtractionContext = createContext<(event: React.MouseEvent, entry: ResourceEntry) => void>(() => {});
export const useGameFileExtractionMenu = () => useContext(ExtractionContext);

type Status = { title: string; message: string; working?: boolean; missing?: string[] };

export function GameFileExtractionMenu({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState<{ entry: ResourceEntry; x: number; y: number }>();
  const [status, setStatus] = useState<Status>();
  const openMenu = (event: React.MouseEvent, entry: ResourceEntry) => {
    event.preventDefault();
    event.stopPropagation();
    if (!status?.working) setMenu({ entry, x: event.clientX, y: event.clientY });
  };
  const extract = async (entry: ResourceEntry, format: ExtractionFormat) => {
    try {
      const result = await extractGameResource(entry, format, () => setStatus({ title: "Extracting resource", message: entry.name, working: true }));
      if (!result) { setStatus(undefined); return; }
      setStatus({
        title: result.missing.length ? "Extraction completed with missing dependencies" : "Extraction complete",
        message: `Saved ${result.files.map(file => file.name).join(", ")}${result.assetCount === undefined ? "" : ` (${result.assetCount} assets)`}.`,
        missing: result.missing,
      });
    } catch (error) {
      setStatus({ title: "Extraction failed", message: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <ExtractionContext.Provider value={openMenu}>
      {children}
      <DropdownMenu open={!!menu} onOpenChange={open => { if (!open) setMenu(undefined); }}>
        <DropdownMenuTrigger asChild>
          <span aria-hidden tabIndex={-1} className="pointer-events-none fixed size-px" style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={0} onCloseAutoFocus={event => event.preventDefault()}>
          {menu && extractionOptions(menu.entry).map(option => (
            <DropdownMenuItem key={option.format} onSelect={() => void extract(menu.entry, option.format)}>
              <Download className="mr-2 h-4 w-4" />{option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!status} onOpenChange={open => { if (!open && !status?.working) setStatus(undefined); }}>
        {status && <DialogContent aria-describedby={undefined}>
          <DialogTitle>{status.title}</DialogTitle>
          <p className="flex items-center gap-2 text-sm break-all">{status.working && <Loader2 className="h-4 w-4 animate-spin" />}{status.message}</p>
          {!!status.missing?.length && <div className="max-h-52 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">{status.missing.join("\n")}</div>}
        </DialogContent>}
      </Dialog>
    </ExtractionContext.Provider>
  );
}
