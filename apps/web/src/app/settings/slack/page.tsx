import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { SlackGateway } from "@/components/settings/slack-gateway";

export const metadata: Metadata = {
  title: "Slack Delivery",
};

export default function SlackConfigurationPage() {
  return (
    <AppShell>
      {/* Page header */}
      <div className="flex flex-col gap-2 pt-stack-comfortable">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-body-sm text-body-sm text-muted">
          <span>Settings</span>
          <span className="text-outline">/</span>
          <span>Integrations</span>
          <span className="text-outline">/</span>
          <span className="text-on-surface">Slack</span>
        </nav>
        <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
          Slack notifications
        </h1>
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          UNIFY only sends alerts to Slack and never reads channels or messages.
        </p>
      </div>

      <SlackGateway />
    </AppShell>
  );
}
