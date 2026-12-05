import { Icon } from "@/components/ui/icon";
import { ToolPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { VerdictBadge } from "@/components/ui/verdict";
import type { Citation, CriterionResult, Finding } from "@/lib/types";

function CitationCard({ citation }: { citation: Citation }) {
  return (
    <div className="rounded-md border border-outline-variant bg-surface-container-low p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToolPill tool={citation.tool}>{citation.locator}</ToolPill>
        <span
          className={`font-mono-code text-micro-label ${
            citation.resolved ? "text-secondary" : "text-error"
          }`}
        >
          {citation.resolved ? "Resolved" : "Unresolved"}
        </span>
      </div>
      <p className="mt-2 border-l-2 border-outline-variant pl-3 font-mono-code text-[12px] leading-relaxed text-on-surface-variant">
        “{citation.excerpt}”
      </p>
    </div>
  );
}

function CriterionRow({ criterion }: { criterion: CriterionResult }) {
  const missing = criterion.missingEvidence ?? [];
  const unresolved = criterion.evidence.filter((citation) => !citation.resolved).length;
  const gaps = missing.length + unresolved;

  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-container [&::-webkit-details-marker]:hidden">
        <span className="mt-0.5 shrink-0 font-mono-code text-micro-label text-muted">
          {criterion.requirementRef}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <VerdictBadge verdict={criterion.verdict} />
            {criterion.freshness !== "CURRENT" ? (
              <span className="rounded-full bg-tertiary-container/30 px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider text-on-tertiary-container">
                Sources {criterion.freshness.toLowerCase()}
              </span>
            ) : null}
            {criterion.reviewRequired ? (
              <span className="rounded-full bg-tertiary-container/30 px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider text-on-tertiary-container">
                Review required
              </span>
            ) : null}
          </span>
          <span className="mt-1.5 block font-body-md text-body-md text-on-surface">
            {criterion.text || "No criterion text recorded."}
          </span>
          <span className="mt-1 block font-mono-code text-micro-label text-muted">
            {criterion.evidence.length} citation{criterion.evidence.length === 1 ? "" : "s"}
            {gaps > 0 ? ` · ${gaps} gap${gaps === 1 ? "" : "s"}` : ""}
          </span>
        </span>

        <Icon
          name="expand_more"
          className="mt-1 shrink-0 text-[18px] text-muted transition-transform group-open:rotate-180"
        />
      </summary>

      <div className="space-y-3 border-t border-outline-variant bg-surface-container-lowest/40 px-4 py-3">
        {criterion.reasonCode || criterion.divergenceTag ? (
          <div className="flex flex-wrap items-center gap-2">
            {criterion.reasonCode ? (
              <span className="rounded bg-error/10 px-2 py-0.5 font-mono-code text-micro-label text-error">
                {criterion.reasonCode}
              </span>
            ) : null}
            {criterion.divergenceTag ? (
              <span className="rounded bg-tertiary-container/30 px-2 py-0.5 font-mono-code text-micro-label text-on-tertiary-container">
                {criterion.divergenceTag}
              </span>
            ) : null}
          </div>
        ) : null}

        {criterion.evidence.length === 0 ? (
          <p className="font-body-sm text-body-sm text-muted">No citations retrieved for this criterion.</p>
        ) : (
          criterion.evidence.map((citation, index) => (
            <CitationCard key={`${citation.locator}-${index}`} citation={citation} />
          ))
        )}

        {missing.length > 0 ? (
          <div className="rounded-md border border-tertiary/20 bg-tertiary-container/10 p-3">
            <p className="font-label-caps text-label-caps uppercase tracking-wider text-tertiary">
              Missing evidence
            </p>
            <ul className="mt-1.5 space-y-1">
              {missing.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 font-body-sm text-body-sm text-on-surface-variant"
                >
                  <Icon name="remove" className="mt-0.5 text-[14px] text-tertiary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}

/** Criterion-by-criterion evidence, expanded only when the reviewer asks. */
export function CriterionResults({ finding }: { finding: Finding }) {
  return (
    <section className="rounded-xl border border-outline-variant bg-surface-container-low">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
        <div>
          <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
            Criterion evidence
          </h2>
          <p className="font-body-sm text-body-sm text-muted">
            What the evidence says, criterion by criterion.
          </p>
        </div>
        <span className="font-mono-code text-micro-label text-muted">
          {finding.criteria.length} {finding.criteria.length === 1 ? "criterion" : "criteria"}
        </span>
      </div>

      {finding.criteria.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon="rule"
            title="No anchored criteria"
            description="This packet does not contain a criterion to verify."
          />
        </div>
      ) : (
        <div className="divide-y divide-outline-variant">
          {finding.criteria.map((criterion) => (
            <CriterionRow key={criterion.criterionId} criterion={criterion} />
          ))}
        </div>
      )}
    </section>
  );
}
