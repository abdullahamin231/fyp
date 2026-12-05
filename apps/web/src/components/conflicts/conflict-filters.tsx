"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import type { ConflictFilters } from "@/lib/domain/conflict-filters";

const selectClass =
  "w-full appearance-none rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 pr-7 font-body-sm text-body-sm text-on-surface transition focus:border-outline focus:outline-none";

const STATUS_TABS: { id: ConflictFilters["status"]; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "acknowledged", label: "Acknowledged" },
  { id: "resolved", label: "Resolved" },
  { id: "suppressed", label: "Suppressed" },
];

/** Every filter is a URL parameter, so a filtered inbox is a link someone can share. */
export function ConflictFilterBar({
  filters,
  counts,
  rules,
  csv,
}: {
  filters: ConflictFilters;
  counts: Record<string, number>;
  rules: { value: string; label: string }[];
  csv: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(filters.q);

  function set(name: keyof ConflictFilters, value: string) {
    const next = new URLSearchParams(params.toString());
    if (!value || value === "all") next.delete(name);
    else next.set(name, value);
    router.replace(`/conflicts${next.size ? `?${next}` : ""}`);
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `unify-conflicts-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section
      aria-label="Table filters and toolbar"
      className="rounded-xl border border-outline-variant bg-surface-container-low p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex flex-wrap rounded-md bg-surface-container-lowest p-0.5">
          {STATUS_TABS.map((tab) => {
            const active = tab.id === filters.status;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => set("status", tab.id)}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-body-sm text-body-sm transition ${
                  active
                    ? "bg-surface-container-high font-medium text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {tab.label}
                <span className="font-mono-code text-[11px] text-muted">{counts[tab.id] ?? 0}</span>
              </button>
            );
          })}
        </div>

        <form
          className="relative min-w-[180px] flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            set("q", q.trim());
          }}
        >
          <Icon
            name="search"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-muted"
          />
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            onBlur={() => q.trim() !== filters.q && set("q", q.trim())}
            className="w-full rounded-md border border-outline-variant bg-surface-container-lowest py-1.5 pl-8 pr-3 font-mono-code text-mono-code text-on-surface transition placeholder:text-muted focus:border-outline focus:outline-none"
            placeholder="Search conflicts…"
            type="search"
          />
        </form>

        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:text-on-surface [&::-webkit-details-marker]:hidden">
            <Icon name="tune" className="text-[16px]" />
            Filters
          </summary>
          <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-lg border border-outline-variant bg-surface-container-high p-3 shadow-xl">
            <div className="grid gap-2.5">
              <label className="grid gap-1">
                <span className="font-label-caps text-label-caps uppercase tracking-wider text-muted">
                  Severity
                </span>
                <select
                  aria-label="Severity"
                  value={filters.severity}
                  onChange={(event) => set("severity", event.target.value)}
                  className={selectClass}
                >
                  <option value="all">All severities</option>
                  <option value="critical">Critical</option>
                  <option value="warning">Warning</option>
                  <option value="info">Info</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="font-label-caps text-label-caps uppercase tracking-wider text-muted">
                  Rule
                </span>
                <select
                  aria-label="Rule"
                  value={filters.rule}
                  onChange={(event) => set("rule", event.target.value)}
                  className={selectClass}
                >
                  <option value="all">All rules</option>
                  {rules.map((rule) => (
                    <option key={rule.value} value={rule.value}>
                      {rule.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </details>

        <button
          type="button"
          onClick={exportCsv}
          className="rounded-md border border-outline-variant p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          title="Export the filtered findings as CSV"
        >
          <Icon name="download" className="text-[18px]" />
        </button>
      </div>
    </section>
  );
}
