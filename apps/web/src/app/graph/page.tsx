import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { RelationshipExplorer } from "@/components/graph/relationship-explorer";
import { GraphRefreshButton } from "@/components/graph/refresh-button";
import { graphStats } from "@/lib/domain/graph";
import { loadExplorerGraph } from "@/lib/data/graph";

export const metadata: Metadata = {
  title: "Graph Explorer",
  description:
    "Relationship graph across Jira, GitHub, Figma and tests — decisive links solid, inferred and unconfirmed links dashed.",
};

export default async function GraphExplorerPage() {
  const relationshipGraph = await loadExplorerGraph();
  const stats = graphStats(relationshipGraph);

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-headline-lg text-headline-lg text-on-surface">
            Relationship Graph Explorer
          </h2>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2 py-1 rounded bg-surface-container-high border border-outline-variant text-micro-label font-mono-code">
            {stats.nodes} Nodes
          </span>
          <span className="px-2 py-1 rounded bg-surface-container-high border border-outline-variant text-micro-label font-mono-code">
            {stats.edges} Edges
          </span>
          <GraphRefreshButton />
          <Link
            href="/graph/artifacts"
            className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          >
            Artifact view
            <Icon name="arrow_forward" className="text-[16px]" />
          </Link>
        </div>
      </div>

      <RelationshipExplorer graph={relationshipGraph} />
    </AppShell>
  );
}
