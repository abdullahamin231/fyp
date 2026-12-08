import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { loadEvalMetrics } from "@/lib/data/evaluation";
import type { EvalMetric } from "@/lib/types";

export const metadata: Metadata = {
  title: "Evaluation",
  description:
    "Counts over stored verdicts showing how the gate and the model behaved. They do not measure model accuracy.",
};

/* ------------------------------------------------------------------- data */

const statusMeta: Record<
  EvalMetric["status"],
  { label: string; icon: string; text: string; chip: string }
> = {
  pass: { label: "PASS", icon: "check_circle", text: "text-secondary", chip: "bg-secondary/10" },
  watch: { label: "WATCH", icon: "visibility", text: "text-tertiary", chip: "bg-tertiary-container/30" },
  fail: { label: "FAIL", icon: "error", text: "text-error", chip: "bg-error-container/30" },
};

/* ----------------------------------------------------------------- pieces */

function SectionHeading({
  kicker,
  title,
  note,
  action,
}: {
  kicker?: string;
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div className="min-w-0">
        {kicker ? (
          <span className="font-label-caps text-label-caps uppercase text-muted tracking-wider">
            {kicker}
          </span>
        ) : null}
        <h2 className="font-headline-md text-headline-md font-bold text-on-surface mt-0.5">
          {title}
        </h2>
        {note ? (
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">{note}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------- page */

export default async function EvaluationPage() {
  const evalMetrics = await loadEvalMetrics();

  return (
    <AppShell>
      {/* Restricted header */}
      <div className="rounded-lg border border-outline-variant bg-surface-container-low p-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline-lg text-headline-lg font-bold text-on-surface tracking-tight">
            System Evaluation &amp; Benchmark Metrics
          </h1>
          <p className="font-body-sm text-body-sm text-muted">
            Internal benchmark view — not visible to tenants.
          </p>
        </div>
      </div>

      {/* Headline metric tiles from evalMetrics */}
      <section aria-label="Evaluation metrics">
        <SectionHeading
          title="Verdict gate and model behaviour"
          note="Counts over stored verdicts. They show how the gate and the model behaved, not how accurate the model is."
        />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter">
          {evalMetrics.length === 0 ? (
            <div className="col-span-full p-8 rounded-xl bg-surface-container shadow-sm text-center">
              <Icon name="analytics" className="text-[28px] text-muted mb-2" />
              <p className="font-body-md text-body-md font-semibold text-on-surface">
                No evaluation results yet
              </p>
            </div>
          ) : null}
          {evalMetrics.map((metric) => {
            const meta = statusMeta[metric.status];
            return (
              <div
                key={metric.id}
                className="p-4 rounded-xl bg-surface-container shadow-sm flex flex-col justify-between gap-3 relative overflow-hidden group hover:bg-surface-container-high transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label-caps text-label-caps uppercase text-muted tracking-wider">
                    {metric.label}
                  </span>
                  <Icon name={meta.icon} className={`${meta.text} text-[18px]`} />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-headline-lg text-headline-lg font-bold text-on-surface font-mono-code">
                    {metric.value}
                  </span>
                  <span className={`px-1.5 py-0.2 rounded font-mono-code text-micro-label font-bold ${meta.chip} ${meta.text}`}>
                    {meta.label}
                  </span>
                </div>
                <div className="flex items-center text-micro-label font-mono-code bg-surface-container-lowest/60 rounded-lg px-2.5 py-1.5">
                  <span className="text-on-surface-variant">target {metric.target ?? "—"}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}
