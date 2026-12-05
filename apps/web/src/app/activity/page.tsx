import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/stat-card";
import { ActivityFeed } from "@/components/activity/activity-feed";
import { listActivity } from "@/lib/data/activity";

export const metadata: Metadata = {
  title: "Activity Feed",
  description:
    "Everything UNIFY ingested, linked, verified and delivered — with the actor and provenance for every event.",
};

export default async function ActivityFeedPage() {
  const activity = await listActivity();

  return (
    <AppShell>
      <PageHeader
        title="Activity"
        description="Everything UNIFY ingested, linked, verified and delivered — with the actor and provenance for every event."
        actions={
          <Link
            href="/ingest"
            className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          >
            <Icon name="input" className="text-[16px]" />
            Ingestion
          </Link>
        }
      />
      <ActivityFeed events={activity} />
    </AppShell>
  );
}
