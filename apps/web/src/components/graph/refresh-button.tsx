"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";

/**
 * Reloads the graph data without reloading the site. `router.refresh()`
 * re-runs the server page and swaps in the new props; client components stay
 * mounted, so the explorer keeps its filters, open group and selection.
 */
export function GraphRefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      title="Reload graph data (keeps your filters and group)"
      className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-60"
    >
      <Icon name="refresh" className={`text-[16px] ${pending ? "animate-spin" : ""}`} />
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
