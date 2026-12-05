import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { ToolPill } from "@/components/ui/badge";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { CopyLinkButton } from "@/components/conflict-detail/copy-link-button";
import { WatchToggle } from "@/components/conflict-detail/watch-toggle";
import { CriterionResults } from "@/components/conflict-detail/criterion-results";
import {
  AffectedArtifactsSection,
  EvidenceCaseSection,
  EvidenceChainSection,
} from "@/components/conflict-detail/sections";
import { ProvenancePanel } from "@/components/conflict-detail/provenance";
import { ResolutionDock } from "@/components/conflict-detail/resolution-dock";
import { SeverityBadge, StatusBadge, VerdictBadge } from "@/components/ui/verdict";
import { policyForFinding } from "@/lib/domain/policy-for-finding";
import { formatUtcFull } from "@/lib/domain/conflict-detail";
import { getFindingDetail } from "@/lib/data/queries";
import { loadFindingTimeline } from "@/lib/data/audit";
import { loadWatchState } from "@/lib/data/watch";
import type { ArtifactRef } from "@/lib/types";

/**
 * Conflict detail — a server component over the RLS client.
 *
 * The page is ordered by the decision, not by the data model: verdict and
 * actions first, the criterion evidence next, and the packet machinery
 * (hash, model, passes, audit) behind one disclosure.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getFindingDetail(id);
  return { title: detail ? `Conflict ${id}` : "Conflict not found" };
}

function ArtifactTile({ artifact }: { artifact: ArtifactRef }) {
  const content = (
    <div className="flex h-full items-start gap-3 rounded-lg border border-outline-variant bg-surface-container-low p-3 transition-colors hover:bg-surface-container">
      <ToolPill tool={artifact.tool} className="shrink-0">
        {artifact.label}
      </ToolPill>
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono-code text-body-sm text-on-surface">{artifact.ref}</p>
        {artifact.title ? (
          <p className="mt-0.5 line-clamp-2 font-body-sm text-body-sm text-muted">{artifact.title}</p>
        ) : null}
      </div>
      {artifact.href ? (
        <Icon name="open_in_new" className="shrink-0 text-[16px] text-muted" />
      ) : null}
    </div>
  );

  return artifact.href ? (
    <a href={artifact.href} target="_blank" rel="noreferrer" className="block">
      {content}
    </a>
  ) : (
    content
  );
}

function FindingNotFound({ id }: { id: string }) {
  return (
    <EmptyState
      icon="search_off"
      title={`No evidence packet for #${id.slice(0, 8)}`}
      description="This conflict id is not in the workspace index."
      action={
        <Link
          href="/conflicts"
          className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-body-sm text-body-sm font-semibold text-on-primary transition-colors hover:brightness-110"
        >
          <Icon name="arrow_back" className="text-[16px]" />
          Back to conflicts
        </Link>
      }
    />
  );
}

export default async function ConflictDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getFindingDetail(id);

  if (!detail) {
    return (
      <AppShell action={<CopyLinkButton path={`/conflicts/${id}`} />}>
        <FindingNotFound id={id} />
      </AppShell>
    );
  }

  const { finding, passes } = detail;
  const activity = await loadFindingTimeline(finding.id);
  const watch = await loadWatchState(finding.id);
  const policy = policyForFinding(finding);
  const verdict = finding.verdict ?? "INSUFFICIENT_EVIDENCE";
  const description =
    finding.criterionText && finding.criterionText.trim() !== finding.title
      ? finding.criterionText
      : null;

  return (
    <AppShell action={<CopyLinkButton path={`/conflicts/${finding.id}`} />}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-mono-code text-micro-label text-muted">
          <Link href="/conflicts" className="transition-colors hover:text-primary">
            Conflicts
          </Link>
          <span aria-hidden className="text-outline">/</span>
          <span className="text-on-surface">#{finding.id.slice(0, 8)}</span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/conflicts"
            className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant px-2.5 py-1.5 font-body-sm text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          >
            <Icon name="arrow_back" className="text-[16px]" />
            Back to conflicts
          </Link>
          {watch ? <WatchToggle nodeId={watch.nodeId} watching={watch.watching} /> : null}
        </div>
      </div>

      <header className="border-b border-outline-variant pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <VerdictBadge verdict={verdict} />
          <StatusBadge status={finding.status} />
          {finding.freshness !== "CURRENT" ? (
            <span className="rounded-full border border-outline-variant px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider text-muted">
              Sources {finding.freshness.toLowerCase()}
            </span>
          ) : null}
        </div>

        <h1 className="mt-3 max-w-4xl font-headline-lg text-headline-lg text-on-surface">
          {finding.title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-3xl font-body-md text-body-md text-on-surface-variant">
            {description}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono-code text-micro-label text-muted">
          <span>
            Rule <span className="text-on-surface">{finding.policyTitle}</span>
          </span>
          <span>
            Detected <span className="text-on-surface">{formatUtcFull(finding.createdAt)}</span>
          </span>
          <span>
            Age <span className="text-on-surface">{finding.ageLabel}</span>
          </span>
          {finding.assignedTo.length > 0 ? (
            <span>
              Owner <span className="text-on-surface">{finding.assignedTo.join(", ")}</span>
            </span>
          ) : null}
        </div>

        {finding.reasonCode ? (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-error/10 px-2.5 py-1 font-mono-code text-micro-label text-error">
            <Icon name="error" className="text-[14px]" />
            {finding.reasonCode}
          </p>
        ) : null}
      </header>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
              What changed
            </h2>
            <p className="font-body-sm text-body-sm text-muted">
              Artifacts the evidence packet covers.
            </p>
          </div>
          <span className="font-mono-code text-micro-label text-muted">
            {finding.artifacts.length} artifact{finding.artifacts.length === 1 ? "" : "s"}
          </span>
        </div>

        {finding.artifacts.length === 0 ? (
          <EmptyState
            icon="category"
            title="No artifacts recorded"
            description="This packet does not cite any changed artifacts."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {finding.artifacts.map((artifact) => (
              <ArtifactTile key={`${artifact.tool}-${artifact.ref}`} artifact={artifact} />
            ))}
          </div>
        )}
      </section>

      <CriterionResults finding={finding} />

      <Disclosure
        title="Evidence case"
        description="What carries the verdict and what is still missing."
      >
        <EvidenceCaseSection finding={finding} bare />
      </Disclosure>

      <Disclosure
        title="Timeline"
        description="Visual evidence chain and temporal sequence."
      >
        <EvidenceChainSection finding={finding} policy={policy} bare />
      </Disclosure>

      <Disclosure
        title="Artifact previews"
        description="Tool-specific snapshots of the artifacts in this packet."
      >
        <AffectedArtifactsSection finding={finding} />
      </Disclosure>

      <Disclosure
        title="Technical provenance"
        description="Packet hash, verification passes, recipients and the append-only audit trail."
      >
        <ProvenancePanel finding={finding} passes={passes} activity={activity} policy={policy} />
      </Disclosure>

      <ResolutionDock finding={finding} />
    </AppShell>
  );
}
