import { Icon } from "@/components/ui/icon";
import {
  auditTrailFor,
  formatUtc,
  ruleAstFor,
  stakeholdersFor,
} from "@/lib/domain/conflict-detail";
import type { PassRow } from "@/lib/data/rows";
import type { ActivityEvent, Finding, Policy } from "@/lib/types";

const toneText: Record<string, string> = {
  primary: "text-primary",
  secondary: "text-secondary",
  tertiary: "text-tertiary",
  error: "text-error",
  outline: "text-muted",
};

const toneDot: Record<string, string> = {
  primary: "bg-primary",
  secondary: "bg-secondary",
  tertiary: "bg-tertiary",
  error: "bg-error",
  outline: "bg-outline",
};

function Meta({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="font-label-caps text-label-caps uppercase tracking-wider text-muted">{label}</dt>
      <dd className={`truncate text-body-sm text-on-surface ${mono ? "font-mono-code" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

export function ProvenancePanel({
  finding,
  passes,
  activity,
  policy,
}: {
  finding: Finding;
  passes: PassRow[];
  activity: ActivityEvent[];
  policy: Policy;
}) {
  const audit = auditTrailFor(finding, activity);
  const stakeholders = stakeholdersFor(finding);
  const ast = ruleAstFor(finding, policy);

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Meta label="Finding ID" value={finding.id} mono />
        <Meta label="Rule" value={finding.policyTitle} />
        <Meta label="Detected" value={formatUtc(finding.createdAt)} mono />
        <Meta
          label="Packet hash"
          value={finding.packetHash ? `${finding.packetHash.slice(0, 16)}…` : "Not recorded"}
          mono
        />
        <Meta label="Model" value={finding.modelId ?? "Not recorded"} mono />
        <Meta label="Gate outcome" value={finding.gateOutcome ?? "Not recorded"} />
        <Meta label="Stop reason" value={finding.stopReason ?? "Not recorded"} mono />
        <Meta label="Passes" value={String(finding.passCount ?? passes.length)} />
        <Meta
          label="Head commit"
          value={finding.headCommit ? finding.headCommit.slice(0, 12) : "Not recorded"}
          mono
        />
      </dl>

      <section>
        <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
          Verification passes
        </h3>
        {passes.length === 0 ? (
          <p className="mt-2 font-body-sm text-body-sm text-muted">No pass rows recorded.</p>
        ) : (
          <ol className="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {passes.map((pass) => (
              <li key={pass.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded bg-primary/15 font-mono-code text-mono-code font-bold text-primary">
                  {pass.pass_no}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-body-sm text-body-sm font-medium text-on-surface">
                    {pass.stop_reason ? `Stopped: ${pass.stop_reason}` : "Pass recorded"}
                  </p>
                  <p className="font-mono-code text-micro-label text-muted">
                    prompt {pass.prompt_hash.slice(0, 12)} · {pass.duration_ms}ms
                  </p>
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-mono-code text-micro-label ${
                    pass.parsed_ok
                      ? "bg-secondary/15 text-secondary"
                      : "bg-error/10 text-error"
                  }`}
                >
                  {pass.parsed_ok ? "Schema ok" : "Malformed"}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {stakeholders.length > 0 ? (
        <section>
          <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
            Recipients
          </h3>
          <ul className="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {stakeholders.map((person) => (
              <li key={person.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 font-mono-code text-[12px] font-bold text-primary">
                  {person.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-body-sm text-body-sm font-medium text-on-surface">{person.name}</p>
                  <p className="font-mono-code text-micro-label text-muted">{person.role}</p>
                </div>
                <span className={`font-mono-code text-micro-label ${toneText[person.statusTone]}`}>
                  {person.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
          Audit trail
        </h3>
        <ol className="mt-2 space-y-3 border-l border-outline-variant pl-4">
          {audit.map((entry) => (
            <li key={entry.key} className="relative">
              <span
                aria-hidden
                className={`absolute -left-[21px] top-1 h-2 w-2 rounded-full ${toneDot[entry.tone]}`}
              />
              <div className="flex items-center justify-between gap-2 font-mono-code text-micro-label text-muted">
                <span>{entry.time}</span>
                <span className={toneText[entry.tone]}>{entry.tag}</span>
              </div>
              <p className="mt-0.5 font-body-sm text-body-sm font-medium text-on-surface">
                {entry.title}
              </p>
              <p className="font-body-sm text-body-sm text-muted">{entry.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <details className="group rounded-lg border border-outline-variant">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 font-body-sm text-body-sm text-on-surface-variant [&::-webkit-details-marker]:hidden">
          Rule definition
          <Icon
            name="expand_more"
            className="text-[18px] text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <pre className="overflow-x-auto border-t border-outline-variant p-3 font-mono-code text-[11px] leading-5 text-on-surface-variant">
          {ast}
        </pre>
      </details>
    </div>
  );
}
