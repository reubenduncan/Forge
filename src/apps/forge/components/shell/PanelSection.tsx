import React from "react";
import { cn } from "@/apps/forge/ui/lib/utils";

interface PanelSectionProps {
  title: React.ReactNode;
  /** Optional actions rendered on the right of the header. */
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

/** A titled panel surface used throughout the editor docks. */
export const PanelSection: React.FC<PanelSectionProps> = ({
  title,
  actions,
  className,
  bodyClassName,
  children,
}) => {
  return (
    <div className={cn("flex h-full min-h-0 flex-col bg-panel", className)}>
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-border px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        <span className="truncate">{title}</span>
        {actions && <div className="flex items-center gap-1">{actions}</div>}
      </div>
      <div className={cn("min-h-0 flex-1 overflow-auto forge-scroll", bodyClassName)}>
        {children}
      </div>
    </div>
  );
};

/** Centered empty-state hint inside a panel body. */
export const PanelEmptyState: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
    {children}
  </div>
);
