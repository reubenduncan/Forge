import React from "react";
import { useAssetBranch, useAssetBrowser } from "./AssetBrowserContext";
import { ChevronDown, ChevronRight } from "lucide-react";

export function AssetSourceSection({ title, actions, children, expanded }: {
  title: string; actions?: React.ReactNode; children: React.ReactNode; expanded?: boolean;
}) {
  const { onPick } = useAssetBrowser();
  const [visible, toggle] = useAssetBranch(true, expanded, `${onPick ? "picker" : "assets"}:${title}`);
  const Chevron = visible ? ChevronDown : ChevronRight;
  return <section className="h-full overflow-auto forge-scroll" aria-label={title}>
    <div className="sticky top-0 z-10 flex h-7 items-center gap-1 border-b border-border bg-panel">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-1 px-2 text-left text-xs font-semibold hover:bg-accent/60"
        aria-expanded={visible} onClick={toggle}>
        <Chevron size={13} />{title}
      </button>
      {actions}
    </div>
    {visible && children}
  </section>;
}
