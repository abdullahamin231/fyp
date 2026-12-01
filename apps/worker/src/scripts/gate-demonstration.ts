#!/usr/bin/env node
/**
 * Hard gate 1, demonstrated on a recorded output from the real model.
 *
 *   npm run evidence:gate -- --run <evidence dir written by evidence:run>
 *
 * This script is not a model measurement and does not call the model. It takes
 * the output a real run recorded in `readback.json`, puts it through the real
 * `gate()` from `@unify/contracts`, and shows what the gate does with it. Three
 * cases, each printed with the full check list so the reader can see which
 * check fired:
 *
 *   replay              the recorded output, unmodified
 *   no-citations        the same output with `evidence: []` and a decisive
 *                       status — hard gate 1 must reject it and store an
 *                       abstention (proposal §11.8; FR-10)
 *   fabricated-span     the recorded output citing a span id that is not in the
 *                       packet manifest — citation resolution must fail (FR-10)
 *
 * Applicability inputs (`ruleApplicable`, `linksEligible`, `thresholdsOk`) are
 * set to `true` so the demonstration isolates the citation checks: a reader can
 * see that gate 1 rejects an empty-handed decisive verdict *even when everything
 * else passes*. Freshness, the manifest and the packet hash are the recorded
 * values. The runbook says all of this beside the output.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { gate, type GateContext, type VerifierOutput } from "@unify/contracts";
import { makeOutDir, requireArg, writeJson } from "./evidence/support.js";

const runDir = resolve(requireArg("run"));
const outDir = makeOutDir(requireArg("out"));

interface PacketRow {
  id: string;
  criterion_node_id: string;
  packet_hash: string;
  manifest: {
    slots: { slot: string; included: { id: string; contentSha256?: string }[] }[];
  };
}

interface PassRow {
  pass_no: number;
  parsed_ok: boolean;
  raw_output: Record<string, unknown> | null;
  model_and_run: VerifierOutput["modelAndRun"] | null;
  stop_reason: string | null;
}

interface VerdictRow {
  status: VerifierOutput["status"];
  evidence: VerifierOutput["evidence"];
  reason: string;
  missing_evidence: string | null;
  divergence_tag: VerifierOutput["divergenceTag"];
  freshness_state: GateContext["freshnessState"];
  gate_outcome: string;
  stop_reason: GateContext["stopReason"];
  pass_count: number;
  model_and_run: VerifierOutput["modelAndRun"];
}

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(resolve(runDir, name), "utf8")) as T;
}

const readback = readJson<{
  packet: PacketRow | null;
  passes: PassRow[];
  verdict: VerdictRow | null;
}>(`readback.json`);
const env = readJson<{ recordedAt?: string; git?: { sha?: string | null; dirty?: boolean | null } }>(`env.json`);

if (!readback.packet) {
  console.error(`${runDir}/readback.json has no context packet — was that run cancelled before the packet was stored?`);
  process.exit(1);
}
if (!readback.verdict) {
  // The gate context (freshness, pass count, stop reason) is the recorded
  // verdict's. Without one there is nothing to replay against, and inventing
  // defaults would be exactly the kind of fabricated context this project
  // refuses.
  console.error(`${runDir}/readback.json has no verdict row; use a run that reached the gate`);
  process.exit(1);
}
const packet = readback.packet;
const verdict = readback.verdict;

// The model's own answer, before the gate touched it: the last pass whose
// output parsed. `verdicts` holds the gated result, which may already have been
// lowered; the pass row is what the model actually said.
const answered = readback.passes.filter((p) => p.parsed_ok && p.raw_output !== null);
const last = answered[answered.length - 1];
if (!last?.raw_output || !last.model_and_run) {
  console.error("no parsed model output in this run — nothing to replay (a malformed or unavailable run is still valid evidence; it is just not a gate-1 demonstration)");
  process.exit(1);
}

const recorded: VerifierOutput = {
  criterionId: String(last.raw_output.criterionId ?? packet.criterion_node_id),
  status: last.raw_output.status as VerifierOutput["status"],
  evidence: (last.raw_output.evidence ?? []) as VerifierOutput["evidence"],
  reason: String(last.raw_output.reason ?? ""),
  missingEvidence: (last.raw_output.missingEvidence ?? null) as string | null,
  divergenceTag: (last.raw_output.divergenceTag ?? null) as VerifierOutput["divergenceTag"],
  modelAndRun: last.model_and_run,
};

const manifestItemIds = new Set(
  packet.manifest.slots.flatMap((slot) => slot.included.map((item) => item.id)),
);
const manifestContentShas = new Map<string, string>();
for (const slot of packet.manifest.slots) {
  for (const item of slot.included) {
    if (item.contentSha256) manifestContentShas.set(item.id, item.contentSha256);
  }
}

const ctx: GateContext = {
  verdictId: randomUUID(),
  packetId: packet.id,
  manifestItemIds,
  manifestContentShas,
  // Forced true so the demonstration isolates the citation checks (see header).
  ruleApplicable: true,
  linksEligible: true,
  thresholdsOk: true,
  freshnessState: verdict.freshness_state,
  passCount: verdict.pass_count,
  stopReason: verdict.stop_reason,
};

const decisiveStatuses = ["SUPPORTED", "CONTRADICTED", "PARTIAL"] as const;
const decisive =
  (decisiveStatuses as readonly string[]).includes(recorded.status)
    ? recorded.status
    : "SUPPORTED";

const withoutCitations: VerifierOutput = {
  ...recorded,
  status: decisive,
  evidence: [],
};

const firstSpan = recorded.evidence[0];
const fabricated: VerifierOutput | null = firstSpan
  ? {
      ...recorded,
      evidence: [{ ...firstSpan, spanId: "span-not-shown-to-the-model" }, ...recorded.evidence.slice(1)],
    }
  : null;

const cases: {
  name: string;
  input: string;
  outcome: string;
  storedStatus: string;
  storedCitations: number;
  checks: { name: string; ok: boolean; detail: string }[];
}[] = [];

function runCase(name: string, input: string, raw: unknown): typeof cases[number] {
  const result = gate(raw, { ...ctx, verdictId: randomUUID() });
  const summary = {
    name,
    input,
    outcome: result.outcome,
    storedStatus: result.verdict.status,
    storedCitations: result.verdict.evidence.length,
    checks: result.checks.map((c) => ({ name: c.name, ok: c.ok, detail: c.detail })),
  };
  cases.push(summary);
  return summary;
}

runCase("replay", "the recorded model output, unmodified", recorded);
const stripped = runCase(
  "no-citations",
  `status ${decisive} with evidence: []`,
  withoutCitations,
);
const fabricatedCase = fabricated
  ? runCase("fabricated-span", "the recorded output citing an id not in the packet manifest", fabricated)
  : null;

const hardGate1 = stripped.checks.find((c) => c.name === "hard_gate_1");
const assertion = {
  hard_gate_1_rejects: stripped.outcome === "REJECTED",
  hard_gate_1_check_failed: hardGate1?.ok === false,
  stored_as_abstention: stripped.storedStatus === "INSUFFICIENT_EVIDENCE",
  no_citations_stored: stripped.storedCitations === 0,
  ...(fabricatedCase
    ? {
        fabricated_citation_caught:
          fabricatedCase.checks.find((c) => c.name === "citation_resolution")?.ok === false,
      }
    : {}),
};

writeJson(outDir, "gate-demonstration.json", {
  provenance: {
    runDir,
    runRecordedAt: env.recordedAt ?? null,
    runCommit: env.git?.sha ?? null,
    runDirty: env.git?.dirty ?? null,
    packetId: packet.id,
    packetHash: packet.packet_hash,
    manifestItems: manifestItemIds.size,
    modelAndRun: last.model_and_run,
    recordedGateOutcome: verdict.gate_outcome,
    applicability: "ruleApplicable/linksEligible/thresholdsOk forced true to isolate the citation checks",
    note: "gate-1 cases replay a recorded real output through the real gate; no model call was made by this script",
  },
  recordedOutput: recorded,
  gateContext: { ...ctx, manifestItemIds: [...manifestItemIds], manifestContentShas: [...manifestContentShas] },
  cases,
  assertion,
});

console.log(`replaying ${runDir}`);
console.log(`packet   ${packet.packet_hash}  ${manifestItemIds.size} manifest item(s)`);
console.log(`model    ${last.model_and_run.modelId} ${last.model_and_run.modelVersion}`);
console.log("");
for (const c of cases) {
  console.log(`${c.name}: ${c.outcome} → stored ${c.storedStatus}, ${c.storedCitations} citation(s)`);
  for (const check of c.checks) {
    console.log(`  ${check.ok ? "ok  " : "FAIL"} ${check.name}: ${check.detail}`);
  }
  console.log("");
}

console.log("assertions");
for (const [name, ok] of Object.entries(assertion)) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
}
console.log(`\nwrote ${outDir}`);

if (!Object.values(assertion).every(Boolean)) {
  console.error("\ngate 1 did not behave as expected — record this as a finding before changing anything");
  process.exit(1);
}
