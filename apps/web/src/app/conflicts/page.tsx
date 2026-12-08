import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { ToolPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/stat-card";
import { SeverityBadge, VerdictBadge, statusMeta } from "@/components/ui/verdict";
import { ConflictFilterBar } from "@/components/conflicts/conflict-filters";
import {
  applyConflictFilters,
  conflictsCsv,
  parseConflictFilters,
  ruleOptions,
} from "@/lib/domain/conflict-filters";
import { listFindings } from "@/lib/data/queries";
import type { Finding } from "@/lib/types";

/**
 * Conflict inbox — a server component over the RLS client.
 *
 * The query runs as the signed-in reviewer, so what lands in this table is
 * exactly what Postgres says they may see; there is no second, wider query
 * anywhere behind it. Workspaces they don't belong to simply aren't here.
 */

/** Per-status counts derived from the findings list. */
function countsFor(findings: Finding[]) {
  return {
    all: findings.length,
    open: findings.filter((finding) => finding.status === "open").length,
    acknowledged: findings.filter((finding) => finding.status === "acknowledged").length,
    resolved: findings.filter((finding) => finding.status === "resolved").length,
    suppressed: findings.filter((finding) => finding.status === "suppressed").length,
  };
}

function ConflictRow({ finding }: { finding: Finding }) {
  const status = statusMeta[finding.status];
  const verdict = finding.verdict ?? "INSUFFICIENT_EVIDENCE";

  return (
    <tr className="group transition-colors hover:bg-surface-container">
      <td className="px-4 py-3 align-top">
        <SeverityBadge severity={finding.severity} />
      </td>
      <td className="px-4 py-3">
        <Link
          href={`/conflicts/${finding.id}`}
          className="block font-body-md text-body-md font-medium text-on-surface transition-colors hover:text-primary"
        >
          {finding.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-code text-micro-label text-muted">
          <span>{finding.policyTitle}</span>
          <span aria-hidden className="text-outline">·</span>
          <span className={`inline-flex items-center gap-1 ${status.text}`}>
            <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
            {status.label}
          </span>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <VerdictBadge verdict={verdict} compact />
          {finding.artifacts.slice(0, 2).map((artifact) => (
            <ToolPill
              key={`${artifact.tool}-${artifact.ref}`}
              tool={artifact.tool}
              className="max-w-[150px] truncate"
            >
              {artifact.ref}
            </ToolPill>
          ))}
          {finding.artifacts.length > 2 ? (
            <span className="font-mono-code text-micro-label text-muted">
              +{finding.artifacts.length - 2}
            </span>
          ) : null}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 align-top font-mono-code text-micro-label text-muted">
        {finding.ageLabel} ago
      </td>
      <td className="px-4 py-3 text-right align-top">
        <Link
          href={`/conflicts/${finding.id}`}
          aria-label={`Open ${finding.title}`}
          className="inline-flex text-muted transition-colors hover:text-on-surface"
        >
          <Icon name="chevron_right" className="text-[18px]" />
        </Link>
      </td>
    </tr>
  );
}

export default async function ConflictInboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseConflictFilters(await searchParams);
  const allFindings = await listFindings();
  const findingsByStatus = countsFor(allFindings);
  const findings = applyConflictFilters(allFindings, filters);
  const criticalOpen = allFindings.filter(
    (finding) => finding.status === "open" && finding.severity === "critical",
  ).length;
  const reviewOpen = allFindings.filter(
    (finding) => finding.status === "open" && finding.reviewRequired,
  ).length;

  return (
    <AppShell>
      <PageHeader
        title="Conflicts"
        actions={
          <Link
            href="/alerts"
            className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          >
            <Icon name="notifications_active" className="text-[16px]" />
            Open alerts
          </Link>
        }
        meta={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-code text-micro-label text-muted">
            <span>
              <span className="text-on-surface">{findingsByStatus.open}</span> open
            </span>
            <span>
              <span className={criticalOpen > 0 ? "text-error" : "text-on-surface"}>
                {criticalOpen}
              </span>{" "}
              critical
            </span>
            <span>
              <span className={reviewOpen > 0 ? "text-tertiary" : "text-on-surface"}>
                {reviewOpen}
              </span>{" "}
              need review
            </span>
          </div>
        }
      />

      <ConflictFilterBar
        filters={filters}
        counts={findingsByStatus}
        rules={ruleOptions(allFindings)}
        csv={conflictsCsv(findings)}
      />

      <section
        aria-label="Conflict data table"
        className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left select-text">
            <thead>
              <tr className="border-b border-outline-variant bg-surface-container-lowest/80 font-label-caps text-label-caps uppercase tracking-wider text-muted select-none">
                <th className="w-28 px-4 py-3">Severity</th>
                <th className="min-w-[260px] px-4 py-3">Conflict</th>
                <th className="min-w-[280px] px-4 py-3">Evidence</th>
                <th className="w-28 px-4 py-3">Age</th>
                <th className="w-12 px-4 py-3 text-right">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60 font-body-md text-body-md text-on-surface">
              {findings.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12">
                    <EmptyState
                      icon={allFindings.length === 0 ? "inbox" : "filter_alt_off"}
                      title={
                        allFindings.length === 0
                          ? "No findings yet"
                          : "No findings match these filters"
                      }
                      description={
                        allFindings.length === 0
                          ? "Once a source delivers evidence, conflicts will appear here."
                          : "Try clearing the search or widening the severity and rule filters."
                      }
                    />
                  </td>
                </tr>
              ) : null}
              {findings.map((finding) => (
                <ConflictRow key={finding.id} finding={finding} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-outline-variant/60 px-4 py-2.5 font-mono-code text-micro-label text-muted">
          <span>
            showing {findings.length} of {findingsByStatus.all} findings
          </span>
        </div>
      </section>
    </AppShell>
  );
}
