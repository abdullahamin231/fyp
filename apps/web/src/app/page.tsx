import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/stat-card";
import { VerdictBadge, severityMeta, verdictMeta } from "@/components/ui/verdict";
import { listFindings } from "@/lib/data/queries";
import { VERDICTS, type Finding, type Severity, type Verdict } from "@/lib/types";

export const metadata: Metadata = {
  title: "Overview",
  description: "Release readiness, open decisions and evidence coverage.",
};

const severityRank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

type ReadinessTone = "error" | "warning" | "success" | "muted";

const readinessTone: Record<ReadinessTone, { text: string; dot: string; soft: string }> = {
  error: { text: "text-error", dot: "bg-error", soft: "bg-error/10" },
  warning: { text: "text-tertiary", dot: "bg-tertiary", soft: "bg-tertiary/10" },
  success: { text: "text-secondary", dot: "bg-secondary", soft: "bg-secondary/10" },
  muted: { text: "text-muted", dot: "bg-outline", soft: "bg-surface-container-high" },
};

function readinessFor(findings: Finding[]): {
  label: string;
  sentence: string;
  tone: ReadinessTone;
} {
  const open = findings.filter((finding) => finding.status === "open");
  const critical = open.filter((finding) => finding.severity === "critical").length;
  const warning = open.filter((finding) => finding.severity === "warning").length;

  if (findings.length === 0) {
    return {
      label: "No evidence",
      sentence: "Connect a source to start building the evidence graph.",
      tone: "muted",
    };
  }
  if (critical > 0) {
    return {
      label: "Blocked",
      sentence: `${critical} critical conflict${critical === 1 ? "" : "s"} block${critical === 1 ? "s" : ""} release.`,
      tone: "error",
    };
  }
  if (warning > 0) {
    return {
      label: "At risk",
      sentence: `${warning} warning${warning === 1 ? "" : "s"} need${warning === 1 ? "s" : ""} a decision.`,
      tone: "warning",
    };
  }
  if (open.length > 0) {
    return {
      label: "Needs review",
      sentence: `${open.length} open finding${open.length === 1 ? "" : "s"} awaiting review.`,
      tone: "warning",
    };
  }
  return {
    label: "Clear",
    sentence: "No open conflicts. The evidence is consistent.",
    tone: "success",
  };
}

function Metric({
  label,
  value,
  tone = "text-on-surface",
}: {
  label: string;
  value: number;
  tone?: string;
}) {
  return (
    <div>
      <dt className="font-label-caps text-label-caps uppercase tracking-wider text-muted">{label}</dt>
      <dd className={`mt-1 font-headline-md text-headline-md font-semibold ${tone}`}>{value}</dd>
    </div>
  );
}

function DecisionRow({ finding }: { finding: Finding }) {
  const verdict: Verdict = finding.verdict ?? "INSUFFICIENT_EVIDENCE";
  return (
    <Link
      href={`/conflicts/${finding.id}`}
      className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-container"
    >
      <span
        aria-hidden
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${severityMeta[finding.severity].dot}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-body-md text-body-md font-medium text-on-surface group-hover:text-primary">
            {finding.title}
          </span>
          <VerdictBadge verdict={verdict} compact />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-code text-micro-label text-muted">
          <span>{finding.policyTitle}</span>
          <span aria-hidden className="text-outline">·</span>
          <span>{finding.ageLabel} ago</span>
          {finding.artifacts.slice(0, 2).map((artifact) => (
            <span key={`${artifact.tool}-${artifact.ref}`} className="text-on-surface-variant">
              {artifact.ref}
            </span>
          ))}
        </div>
      </div>
      <Icon
        name="chevron_right"
        className="mt-0.5 shrink-0 text-[18px] text-muted group-hover:text-on-surface"
      />
    </Link>
  );
}

function HealthRow({
  label,
  value,
  tone = "text-on-surface",
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <dt className="font-body-sm text-body-sm text-on-surface-variant">{label}</dt>
      <dd className={`font-mono-code text-body-sm ${tone}`}>{value}</dd>
    </div>
  );
}

export default async function DashboardPage() {
  const findings = await listFindings();
  const open = findings.filter((finding) => finding.status === "open");
  const critical = open.filter((finding) => finding.severity === "critical");
  const review = open.filter((finding) => finding.reviewRequired);
  const criteria = findings.flatMap((finding) => finding.criteria);
  const citations = criteria.flatMap((criterion) => criterion.evidence);
  const resolvedCitations = citations.filter((citation) => citation.resolved).length;
  const openGaps = criteria.reduce(
    (total, criterion) =>
      total +
      (criterion.missingEvidence?.length ?? 0) +
      criterion.evidence.filter((citation) => !citation.resolved).length,
    0,
  );
  const verdictCounts = VERDICTS.map((verdict) => ({
    verdict,
    count: criteria.filter((criterion) => criterion.verdict === verdict).length,
  }));
  const decisions = [...open]
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
    .slice(0, 6);
  const readiness = readinessFor(findings);
  const tone = readinessTone[readiness.tone];

  return (
    <AppShell>
      <PageHeader title="Overview" />

      <section className={`rounded-xl border border-outline-variant p-5 ${tone.soft}`}>
        <div className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <p className="font-label-caps text-label-caps uppercase tracking-wider text-muted">
              Release readiness
            </p>
            <div className="mt-2 flex items-center gap-3">
              <span aria-hidden className={`h-3 w-3 rounded-full ${tone.dot}`} />
              <h2 className={`font-headline-lg text-headline-lg ${tone.text}`}>{readiness.label}</h2>
            </div>
            <p className="mt-1 max-w-2xl font-body-md text-body-md text-on-surface-variant">
              {readiness.sentence}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
            <Metric label="Blocking" value={critical.length} tone="text-error" />
            <Metric label="Open" value={open.length} />
            <Metric label="Need review" value={review.length} tone="text-tertiary" />
            <Metric label="Criteria" value={criteria.length} />
          </dl>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-gutter xl:grid-cols-3 xl:items-start">
        <section className="rounded-xl border border-outline-variant bg-surface-container-low xl:col-span-2">
          <div className="flex items-center justify-between gap-3 border-b border-outline-variant px-4 py-3">
            <div>
              <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
                Needs your decision
              </h2>
              <p className="font-body-sm text-body-sm text-muted">
                Open conflicts, highest severity first.
              </p>
            </div>
            <Link
              href="/conflicts"
              className="shrink-0 font-body-sm text-body-sm text-primary transition-colors hover:text-accent-hover"
            >
              All conflicts
            </Link>
          </div>

          {decisions.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon="task_alt"
                title="Nothing needs a decision"
                description="No open conflicts in this workspace."
              />
            </div>
          ) : (
            <div className="divide-y divide-outline-variant">
              {decisions.map((finding) => (
                <DecisionRow key={finding.id} finding={finding} />
              ))}
            </div>
          )}
        </section>

        <div className="flex flex-col gap-gutter">
          <section className="rounded-xl border border-outline-variant bg-surface-container-low">
            <div className="border-b border-outline-variant px-4 py-3">
              <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
                Verdicts
              </h2>
              <p className="font-body-sm text-body-sm text-muted">
                {criteria.length} criteria evaluated
              </p>
            </div>

            <div className="p-4">
              {criteria.length === 0 ? (
                <p className="font-body-sm text-body-sm text-muted">No criteria evaluated yet.</p>
              ) : (
                <>
                  <div className="flex h-2 overflow-hidden rounded-full bg-surface-container-high">
                    {verdictCounts.map(({ verdict, count }) => (
                      <span
                        key={verdict}
                        className={`h-full ${verdictMeta[verdict].dot}`}
                        style={{ width: `${(count / criteria.length) * 100}%` }}
                      />
                    ))}
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {verdictCounts.map(({ verdict, count }) => (
                      <div key={verdict} className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden
                            className={`h-2 w-2 shrink-0 rounded-full ${verdictMeta[verdict].dot}`}
                          />
                          <span className="truncate font-body-sm text-body-sm text-on-surface-variant">
                            {verdictMeta[verdict].label}
                          </span>
                        </span>
                        <span className={`font-mono-code text-body-sm ${verdictMeta[verdict].text}`}>
                          {count}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-outline-variant bg-surface-container-low">
            <div className="border-b border-outline-variant px-4 py-3">
              <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
                Evidence health
              </h2>
            </div>
            <dl className="divide-y divide-outline-variant">
              <HealthRow
                label="Citations resolved"
                value={`${resolvedCitations}/${citations.length}`}
                tone={resolvedCitations === citations.length ? "text-secondary" : "text-tertiary"}
              />
              <HealthRow
                label="Open gaps"
                value={String(openGaps)}
                tone={openGaps === 0 ? "text-secondary" : "text-tertiary"}
              />
              <HealthRow label="Findings" value={String(findings.length)} />
            </dl>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
