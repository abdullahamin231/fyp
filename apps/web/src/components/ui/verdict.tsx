import type { FindingStatus, Severity, Verdict } from "@/lib/types";

/**
 * One vocabulary for the three signals the product turns on: verdict, severity
 * and finding status. Every surface reads from here, so a colour or label can
 * never drift between the overview, the inbox and the evidence case.
 */

export const verdictMeta: Record<
  Verdict,
  { label: string; short: string; icon: string; text: string; dot: string; soft: string }
> = {
  SUPPORTED: {
    label: "Supported",
    short: "Supported",
    icon: "check_circle",
    text: "text-verdict-supported",
    dot: "bg-verdict-supported",
    soft: "bg-verdict-supported/10",
  },
  CONTRADICTED: {
    label: "Contradicted",
    short: "Contradicted",
    icon: "cancel",
    text: "text-verdict-contradicted",
    dot: "bg-verdict-contradicted",
    soft: "bg-verdict-contradicted/10",
  },
  PARTIAL: {
    label: "Partial",
    short: "Partial",
    icon: "adjust",
    text: "text-verdict-partial",
    dot: "bg-verdict-partial",
    soft: "bg-verdict-partial/10",
  },
  INSUFFICIENT_EVIDENCE: {
    label: "Insufficient evidence",
    short: "Insufficient",
    icon: "help",
    text: "text-verdict-insufficient",
    dot: "bg-verdict-insufficient",
    soft: "bg-verdict-insufficient/10",
  },
};

export const severityMeta: Record<
  Severity,
  { label: string; text: string; dot: string; soft: string }
> = {
  critical: { label: "Critical", text: "text-error", dot: "bg-error", soft: "bg-error/10" },
  warning: { label: "Warning", text: "text-tertiary", dot: "bg-tertiary", soft: "bg-tertiary/10" },
  info: { label: "Info", text: "text-muted", dot: "bg-outline", soft: "bg-surface-container-high" },
};

export const statusMeta: Record<
  FindingStatus,
  { label: string; text: string; dot: string }
> = {
  open: { label: "Open", text: "text-error", dot: "bg-error" },
  acknowledged: { label: "Acknowledged", text: "text-tertiary", dot: "bg-tertiary" },
  resolved: { label: "Resolved", text: "text-secondary", dot: "bg-secondary" },
  suppressed: { label: "Suppressed", text: "text-muted", dot: "bg-outline" },
  disputed: { label: "Disputed", text: "text-tertiary", dot: "bg-tertiary" },
  superseded: { label: "Superseded", text: "text-muted", dot: "bg-outline" },
};

export function VerdictBadge({
  verdict,
  compact = false,
}: {
  verdict: Verdict;
  compact?: boolean;
}) {
  const meta = verdictMeta[verdict];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider ${meta.soft} ${meta.text}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {compact ? meta.short : meta.label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const meta = severityMeta[severity];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider ${meta.soft} ${meta.text}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: FindingStatus }) {
  const meta = statusMeta[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-outline-variant px-2 py-0.5 font-label-caps text-label-caps uppercase tracking-wider ${meta.text}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}
