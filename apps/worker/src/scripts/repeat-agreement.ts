#!/usr/bin/env node
/**
 * Hard gate 2 — repeat agreement at temperature 0 (docs/model-runtime.md).
 *
 *   npm run evidence:agreement -- --criterion <uuid> --base <sha> --head <sha> --out <dir> [--runs 3]
 *
 * Builds **one** packet, then runs the bounded verifier loop against that same
 * packet object `--runs` times (default 3), and passes the outputs to the real
 * `repeatAgreement()` from `@unify/contracts` — the same function the gate uses,
 * not a reimplementation of it. The packet is built once on purpose: varying the
 * packet would measure the packet builder, and the threshold is about the
 * *model* holding still at temperature 0.
 *
 * Nothing is written to the graph. This is a measurement of serving behaviour,
 * not a verification: no verdict, packet or pass row is stored, so no model
 * output can reach the graph through this script. The no-write invariant
 * (§24) is therefore structural here rather than a promise.
 *
 * Exit 0 when agreement is at least 95% and every run produced a parseable
 * output; exit 1 otherwise. Below the threshold is a finding about the pinned
 * settings, not a broken script (TODO.md §1.8: the configuration is then not
 * fit to be measured).
 */
import { randomUUID } from "node:crypto";
import { repeatAgreement, type VerifierOutput } from "@unify/contracts";
import { loadConfig } from "../config.js";
import { createServiceClient } from "../db.js";
import { loadCriterion } from "../graph/nodes.js";
import { createModelClient } from "../model/index.js";
import { buildPacket } from "../packet/builder.js";
import { GraphEvidenceProvider } from "../packet/providers/graph.js";
import { runVerifierLoop } from "../verifier/loop.js";
import {
  arg,
  environment,
  makeOutDir,
  requireArg,
  requireSha,
  writeJson,
} from "./evidence/support.js";

const THRESHOLD = 0.95;

const criterionId = requireArg("criterion");
const baseCommit = requireSha("base");
const headCommit = requireSha("head");
const outDir = makeOutDir(requireArg("out"));
const runCount = Math.max(2, Number(arg("runs") ?? 3));
const note = arg("note");

const config = loadConfig();
const client = createServiceClient(config);
const model = createModelClient(config);

writeJson(outDir, "env.json", await environment(config, {
  command: process.argv.slice(2),
  note: note ?? null,
  runs: runCount,
}));

const criterion = await loadCriterion(client, criterionId);
const provider = new GraphEvidenceProvider(client);
const bundle = await provider.load({
  criterionNodeId: criterion.id,
  workspaceId: criterion.workspaceId,
  baseCommit,
  headCommit,
});

// Built once; every run below sees these exact bytes.
const built = buildPacket({
  packetId: randomUUID(),
  criterion: { id: criterion.id, text: criterion.text, requirementRef: criterion.requirementRef },
  baseCommit,
  headCommit,
  tokenBudget: config.tokenBudget,
  slotBudgets: config.slotBudgets,
  sources: bundle.sources,
});

console.log(`packet   ${built.packet.packetHash}  items ${built.itemIds.size}`);
if (built.itemIds.size === 0) {
  console.log("warning: the packet admits no evidence; every pass 1 will abstain and agreement will be trivially 1");
}
console.log(`model    ${model.describe().modelId}  temperature ${model.describe().settings.temperature}`);
console.log("");

const runs: {
  run: number;
  stopReason: string;
  passCount: number;
  passStops: (string | null)[];
  durationsMs: number[];
  output: VerifierOutput | null;
}[] = [];

for (let i = 1; i <= runCount; i += 1) {
  const loop = await runVerifierLoop({
    model,
    packet: built,
    criterionId: criterion.id,
    timeoutMs: config.modelTimeoutMs,
    weakCitationThreshold: config.weakCitationThreshold,
  });
  runs.push({
    run: i,
    stopReason: loop.stopReason,
    passCount: loop.passCount,
    passStops: loop.passes.map((p) => p.stopReason),
    durationsMs: loop.passes.map((p) => p.durationMs),
    output: loop.output,
  });
  console.log(
    `run ${i}    stop=${loop.stopReason}  passes=${loop.passCount}  ` +
      `status=${loop.output?.status ?? "(no output)"}  citations=${loop.output?.evidence.length ?? "-"}  ` +
      `total=${loop.passes.reduce((sum, p) => sum + p.durationMs, 0)} ms`,
  );
}

const outputs = runs.map((r) => r.output).filter((o): o is VerifierOutput => o !== null);
const unparsed = runs.length - outputs.length;

// Descriptive only: the figure below is `repeatAgreement`'s, not this script's.
const key = (o: VerifierOutput) => JSON.stringify([o.status, [...o.evidence.map((e) => e.spanId)].sort()]);
const tally = new Map<string, number>();
for (const output of outputs) tally.set(key(output), (tally.get(key(output)) ?? 0) + 1);
const modal = [...tally.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;

const agreement = outputs.length === 0 ? null : repeatAgreement(outputs);

writeJson(outDir, "runs.json", {
  packetHash: built.packet.packetHash,
  promptHash: built.packet.promptHash,
  packetItemCount: built.itemIds.size,
  criterionId: criterion.id,
  baseCommit,
  headCommit,
  model: model.describe(),
  runs,
  measurable: unparsed === 0 && outputs.length > 0,
  unparsedRuns: unparsed,
  agreement,
  threshold: THRESHOLD,
  meetsThreshold: agreement !== null && agreement >= THRESHOLD,
  modalPair: modal ? { key: modal[0], runs: modal[1] } : null,
});

console.log("");
if (agreement === null) {
  console.log(`agreement   not computable — ${unparsed}/${runs.length} run(s) produced no parseable VerifierOutput`);
  console.log(`            record this as a finding; there is no figure to report`);
  process.exit(1);
}
console.log(`agreement   ${(agreement * 100).toFixed(1)}%  (threshold ${(THRESHOLD * 100).toFixed(0)}%)`);
console.log(`modal pair  ${modal?.[1]}/${outputs.length} runs  ${modal?.[0] ?? "?"}`);
if (unparsed > 0) {
  console.log(`            ${unparsed}/${runs.length} run(s) produced no parseable output and were excluded`);
}
console.log(`\nwrote ${outDir}`);

if (agreement < THRESHOLD || unparsed > 0) {
  console.error(
    "\nhard gate 2 not met — this means the pinned settings are not reproducible, " +
      "not that the run should be retried until it passes",
  );
  process.exit(1);
}
