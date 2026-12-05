"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";

/**
 * The top-bar search affordance. It looks like an input but is a button: the
 * actual search workspace is a route, and ⌘K/Ctrl-K is the shortest path to it.
 */
export function SearchLauncher() {
  const router = useRouter();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        router.push("/search");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  return (
    <button
      type="button"
      onClick={() => router.push("/search")}
      aria-label="Search artifacts, conflicts and rules"
      className="relative flex w-full max-w-md items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-2.5 py-1.5 text-left transition-colors hover:border-outline hover:bg-surface-container-high"
    >
      <Icon name="search" className="text-[17px] text-muted" />
      <span className="flex-1 truncate font-mono-code text-mono-code text-muted">
        Search artifacts, conflicts, rules…
      </span>
      <kbd className="rounded border border-outline-variant bg-surface-container-highest px-1.5 py-0.5 font-mono-code text-[11px] text-muted">
        ⌘K
      </kbd>
    </button>
  );
}
