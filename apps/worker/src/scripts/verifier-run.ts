#!/usr/bin/env node
/**
 * Record one verifier run against the configured model (docs/model-runtime.md,
 * the FYP-1 rows for hard gate 1, hard gate 2 and degraded mode).
 *
 *   npm run evidence:run -- --criterion <uuid> --base <sha> --head <sha> --out <dir>
 *
 * It does exactly what the worker does — enqueue, claim, build the packet, run
 * the bounded loop, gate, persist — and then reads the result back out of the
 * database into the directory you name, so the run is committed as evidence
 * rather than described afterwards. It adds no behaviour to the pipeline: the
 * only code it calls is the code under test.
 *
 * `--expect-unavailable` asserts the degraded-mode shape (NFR-04) instead of
 * leaving the reader to eyeball it: job succeeded, stop reason
 * `MODEL_UNAVAILABLE`, verdict `INSUFFICIENT_EVIDENCE`, one pass, no job error.
 * Exit code 1 means that shape was not produced — a finding, not a crash.
 *
 * Refuses to run when the queue holds any other job, so the evidence directory
 * cannot quietly mix in another criterion's work.
 */
import { execFileSync } from "node:child_process";
import { loadConfig } from "../config.js";
import { createServiceClient } from "../db.js";
import { createModelClient } from "../model/index.js";
import { GraphEvidenceProvider } from "../packet/providers/graph.js";
import { drainQueue, type JobOutcome } from "../runner.js";
import {
  arg,
  environment,
  flag,
  makeOutDir,
  requireArg,
  requireSha,
  teeLogger,
  writeJson,
} from "./evidence/support.js";

const criterionId = requireArg("criterion");
const baseCommit = requireSha("base");
const headCommit = requireSha("head");
const outDir = makeOutDir(requireArg("out"));
const note = arg("note");

const config = loadConfig();
const client = createServiceClient(config);

/**
 * A polling worker (`unify-worker`, or `npm run dev` on the A100) claims a
 * queued job within one poll interval — three seconds by default. If it is
 * running, the job this script enqueues is taken by the other process and
 * `drainQueue` below finds an empty queue: the run still happens, but its
 * output is not captured here. Refusing is friendlier than a confusing
 * "queue empty" after a five-minute model call.
 */
function installedWorkerIsActive(): boolean {
  try {
    execFileSync("systemctl", ["is-active", "--quiet", "unify-worker"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

if (installedWorkerIsActive() && !flag("allow-running-worker")) {
  console.error(
    "the unify-worker service is active and will claim the job first.\n" +
      "Stop it for the run (sudo systemctl stop unify-worker), then start it again afterwards,\n" +
      "or pass --allow-running-worker if you know this host has no polling worker.",
  );
  process.exit(2);
}

async function one(
  table: string,
  column: string,
  value: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await client.from(table).select("*").eq(column, value).maybeSingle();
  if (error) throw new Error(`${table}.${column}=${value}: ${error.message}`);
  return (data as Record<string, unknown> | null) ?? null;
}

async function rows(
  table: string,
  filters: Record<string, string>,
  order?: { column: string; ascending: boolean },
): Promise<Record<string, unknown>[]> {
  let query = client.from(table).select("*");
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  if (order) query = query.order(order.column, { ascending: order.ascending });
  const { data, error } = await query;
  if (error) throw new Error(`${table}: ${error.message}`);
  return (data as Record<string, unknown>[] | null) ?? [];
}

// ---- 1 · what is about to run ----------------------------------------------
writeJson(outDir, "env.json", await environment(config, { command: process.argv.slice(2), note: note ?? null }));
const log = teeLogger(outDir);
log("evidence run starting", { criterionId, baseCommit, headCommit, outDir });

// ---- 2 · queue the work -----------------------------------------------------
const { data: jobId, error: enqueueError } = await client.rpc("enqueue_verification", {
  p_criterion_node_id: criterionId,
  p_base_commit: baseCommit,
  p_head_commit: headCommit,
  p_requested_by: null,
});
if (enqueueError || typeof jobId !== "string") {
  console.error(`enqueue_verification failed: ${enqueueError?.message ?? "no job id returned"}`);
  process.exit(1);
}
log("enqueued", { jobId });

// `npm run once` drains whatever is queued. An evidence directory that also
// contains another criterion's verdict is not evidence for this one.
const open = await rows("verification_jobs", { state: "queued" });
const other = open.filter((row) => row.id !== jobId);
const running = (await rows("verification_jobs", { state: "running" })).filter(
  (row) => row.id !== jobId,
);
if (other.length > 0 || running.length > 0) {
  writeJson(outDir, "aborted.json", {
    reason: "the queue holds work that is not this run",
    jobId,
    otherQueued: other.map((row) => ({ id: row.id, criterion: row.criterion_node_id })),
    otherRunning: running.map((row) => ({ id: row.id, criterion: row.criterion_node_id })),
  });
  console.error(
    `queue holds ${other.length} other queued and ${running.length} other running job(s); ` +
      `drain it first so this run's evidence is only this run's`,
  );
  process.exit(1);
}

// ---- 3 · run it -------------------------------------------------------------
const model = createModelClient(config);
const provider = new GraphEvidenceProvider(client);
const outcomes = await drainQueue({ client, config, model, provider, logger: log }, config.maxIdleClaims);
const outcome: JobOutcome | undefined = outcomes.find((o) => o.jobId === jobId) ?? outcomes[0];
if (!outcome) {
  // Another process claimed it (a polling worker started between the check
  // above and the enqueue), or the queue RPC returned a job it then cancelled.
  const current = await one("verification_jobs", "id", jobId);
  writeJson(outDir, "not-claimed.json", {
    reason: "this process did not run the job it enqueued",
    jobId,
    state: current?.state ?? null,
    stopReason: current?.last_stop_reason ?? null,
    error: current?.last_error ?? null,
  });
  console.error(
    `the job was queued but this process did not run it (state now: ${String(current?.state ?? "unknown")}); ` +
      `check whether a polling worker is active, then rerun into a fresh directory`,
  );
  process.exit(1);
}
writeJson(outDir, "outcome.json", outcome);
log("job finished", { jobId: outcome.jobId, state: outcome.state, gateOutcome: outcome.gateOutcome, stopReason: outcome.stopReason });

// ---- 4 · read the record back out of the database ---------------------------
const job = await one("verification_jobs", "id", outcome.jobId);
const packet = outcome.packetId
  ? await one("context_packets", "id", outcome.packetId)
  : null;
const passes = await rows("verifier_passes", { job_id: outcome.jobId }, { column: "pass_no", ascending: true });
const verdict = packet ? await one("verdicts", "packet_id", String(packet.id)) : null;
const finding = verdict ? await one("findings", "verdict_id", String(verdict.id)) : null;

writeJson(outDir, "readback.json", {
  job,
  packet,
  passes,
  verdict,
  finding,
});

// ---- 5 · say what happened --------------------------------------------------
console.log("");
console.log(`job         ${outcome.jobId}  ${outcome.state}`);
console.log(`stop reason ${verdict?.stop_reason ?? outcome.stopReason ?? "(none recorded)"}  passes ${passes.length}`);
console.log(`packet      ${packet?.packet_hash ?? "(none)"}`);
console.log(`verdict     ${verdict?.status ?? "(none)"}  gate ${verdict?.gate_outcome ?? "(none)"}  citations ${Array.isArray(verdict?.evidence) ? verdict.evidence.length : 0}`);
if (verdict?.reason) console.log(`reason      ${String(verdict.reason)}`);
if (verdict?.model_and_run) {
  const meta = verdict.model_and_run as Record<string, unknown>;
  console.log(`model       ${meta.modelId ?? "?"} ${meta.modelVersion ?? ""}  ${meta.durationMs ?? "?"} ms`);
}
for (const pass of passes) {
  console.log(
    `pass ${pass.pass_no}      parsedOk=${pass.parsed_ok} stop=${pass.stop_reason ?? "-"} ${pass.duration_ms ?? "?"} ms`,
  );
}
console.log(`\nwrote ${outDir}`);

// ---- 6 · degraded mode: assert the shape NFR-04 promises --------------------
if (flag("expect-unavailable")) {
  const checks: { check: string; ok: boolean; observed: unknown }[] = [
    { check: "job succeeded (not failed, not crashed)", ok: job?.state === "succeeded", observed: job?.state },
    { check: "job error is null", ok: job?.last_error === null || job?.last_error === undefined, observed: job?.last_error },
    { check: "verdict stop reason is MODEL_UNAVAILABLE", ok: verdict?.stop_reason === "MODEL_UNAVAILABLE", observed: verdict?.stop_reason },
    { check: "verdict is INSUFFICIENT_EVIDENCE", ok: verdict?.status === "INSUFFICIENT_EVIDENCE", observed: verdict?.status },
    { check: "exactly one pass recorded", ok: passes.length === 1, observed: passes.length },
    {
      check: "that pass recorded MODEL_UNAVAILABLE",
      ok: passes.length === 1 && passes[0]?.stop_reason === "MODEL_UNAVAILABLE",
      observed: passes[0]?.stop_reason ?? null,
    },
    { check: "no evidence span was invented", ok: Array.isArray(verdict?.evidence) && verdict.evidence.length === 0, observed: verdict?.evidence },
  ];
  writeJson(outDir, "degraded-checks.json", checks);
  console.log("");
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.check}  (observed: ${JSON.stringify(c.observed)})`);
  if (checks.some((c) => !c.ok)) {
    console.error("\ndegraded-mode run did not produce the expected shape — record it as a finding, do not retry until it passes");
    process.exit(1);
  }
}

process.exit(outcome.state === "failed" ? 1 : 0);
