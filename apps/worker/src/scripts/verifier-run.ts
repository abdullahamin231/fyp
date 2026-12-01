#!/usr/bin/env node
/**
 * Record one verifier run (docs/model-runtime.md, the FYP-1 rows for hard
 * gate 1, hard gate 2 and degraded mode).
 *
 *   npm run evidence:run -- --criterion <uuid> --base <sha> --head <sha> --out <dir>
 *   npm run evidence:run -- --job <uuid> --out <dir>          # capture, do not run
 *
 * Live mode does exactly what the worker does — enqueue, claim, build the
 * packet, run the bounded loop, gate, persist — and then reads the result back
 * out of the database. `--job` captures a run that already happened: same
 * readback, no enqueue, no model call, nothing written to the database.
 *
 * Capture mode exists because a run is evidence once it is recorded, not once
 * it is repeated. It records the job, packet, passes, verdict and finding
 * verbatim, and it checks the two things that decide whether the record still
 * describes today's pipeline: whether each pass's `promptHash` matches the
 * current prompt template, and whether the model tag matches `config.ts`. If
 * either has moved, the record says so rather than implying otherwise.
 *
 * `--expect-unavailable` asserts the degraded-mode shape (NFR-04): job
 * succeeded, stop reason `MODEL_UNAVAILABLE`, verdict `INSUFFICIENT_EVIDENCE`,
 * one pass, no job error. Exit 1 means that shape was not produced — a finding,
 * not a crash.
 *
 * Live mode refuses to run when the queue holds any other job, so an evidence
 * directory cannot quietly mix in another criterion's work.
 */
import { execFileSync } from "node:child_process";
import { loadConfig } from "../config.js";
import { createServiceClient } from "../db.js";
import { createModelClient } from "../model/index.js";
import { GraphEvidenceProvider } from "../packet/providers/graph.js";
import { drainQueue, type JobOutcome } from "../runner.js";
import { passPromptHash } from "../verifier/prompts.js";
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

const outDir = makeOutDir(requireArg("out"));
const note = arg("note");
const captureJobId = arg("job");

const config = loadConfig();
const client = createServiceClient(config);

/**
 * A polling worker (`unify-worker`, or `npm run dev` on the A100) claims a
 * queued job within one poll interval — three seconds by default. If it is
 * running, the job this script enqueues is taken by the other process and
 * `drainQueue` below finds an empty queue: the run still happens, but its
 * output is not captured here.
 */
function installedWorkerIsActive(): boolean {
  try {
    execFileSync("systemctl", ["is-active", "--quiet", "unify-worker"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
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

if (!captureJobId) {
  requireArg("criterion");
  requireSha("base");
  requireSha("head");
  if (installedWorkerIsActive() && !flag("allow-running-worker")) {
    console.error(
      "the unify-worker service is active and will claim the job first.\n" +
        "Stop it for the run (sudo systemctl stop unify-worker), then start it again afterwards,\n" +
        "or pass --allow-running-worker if you know this host has no polling worker.",
    );
    process.exit(2);
  }
}

// ---- 1 · what is about to be recorded --------------------------------------
const env = await environment(config, {
  command: process.argv.slice(2),
  note: note ?? null,
  mode: captureJobId ? "capture" : "live",
  ...(captureJobId
    ? {
        captureCaveats: [
          "This records a run that already happened; no model call and no database write was made by this script.",
          "workerSettings and providerInUse below are the configuration as it stands NOW, not a claim about the code that produced the run.",
          "The producing commit is not recorded by the run itself; promptMatchesCurrentCode is the check that stands in for it.",
        ],
      }
    : {}),
});
writeJson(outDir, "env.json", env);

let outcome: JobOutcome | null = null;
let jobId: string;
const log = teeLogger(outDir);

if (captureJobId) {
  jobId = captureJobId;
  log("capture starting", { jobId, note: "no model call, no database write" });
  console.log(`capturing job ${jobId} — no model call, no writes`);
} else {
  const criterionId = requireArg("criterion");
  const baseCommit = requireSha("base");
  const headCommit = requireSha("head");
  log("evidence run starting", { criterionId, baseCommit, headCommit, outDir });

  // ---- 2 · queue the work ---------------------------------------------------
  const { data, error } = await client.rpc("enqueue_verification", {
    p_criterion_node_id: criterionId,
    p_base_commit: baseCommit,
    p_head_commit: headCommit,
    p_requested_by: null,
  });
  if (error || typeof data !== "string") {
    console.error(`enqueue_verification failed: ${error?.message ?? "no job id returned"}`);
    process.exit(1);
  }
  jobId = data;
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

  // ---- 3 · run it -----------------------------------------------------------
  const model = createModelClient(config);
  const provider = new GraphEvidenceProvider(client);
  const drained = await drainQueue({ client, config, model, provider, logger: log }, config.maxIdleClaims);
  outcome = drained.find((o) => o.jobId === jobId) ?? null;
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
  log("job finished", {
    jobId: outcome.jobId,
    state: outcome.state,
    gateOutcome: outcome.gateOutcome,
    stopReason: outcome.stopReason,
  });
}

// ---- 4 · read the record back out of the database ---------------------------
const job = await one("verification_jobs", "id", jobId);
const passes = await rows("verifier_passes", { job_id: jobId }, { column: "pass_no", ascending: true });
// The packet this job used, named by its own pass records. Falling back to the
// criterion's latest packet would silently pick a *re-verification's* packet
// for a capture — the same criterion can have several, and only one is this
// job's.
const refs = (passes[0]?.input_refs ?? {}) as { packetId?: unknown };
const packet = typeof refs.packetId === "string"
  ? await one("context_packets", "id", refs.packetId)
  : outcome?.packetId
    ? await one("context_packets", "id", outcome.packetId)
    : job?.criterion_node_id
      ? await rows("context_packets", { criterion_node_id: String(job.criterion_node_id) })
          .then((list) => list[list.length - 1] ?? null)
      : null;
if (!packet) {
  console.error(`no context packet found for job ${jobId} — was it cancelled before the packet was stored?`);
}
const verdict = packet ? await one("verdicts", "packet_id", String(packet.id)) : null;
const finding = verdict ? await one("findings", "verdict_id", String(verdict.id)) : null;

/**
 * Would today's code have sent the same instructions? `passPromptHash` is a
 * hash of the pass template, so a match means the recovered run judged the
 * packet under the prompts in this working tree. A mismatch does not invalidate
 * the run; it says the record predates a prompt change, which a reader needs.
 */
const promptKinds = { 1: "scope", 2: "verify", 3: "critic" } as const;
const currentPrompts = {
  scope: passPromptHash("scope"),
  verify: passPromptHash("verify"),
  critic: passPromptHash("critic"),
};
const promptChecks = passes.map((pass) => {
  const kind = promptKinds[pass.pass_no as 1 | 2 | 3];
  const recorded = typeof pass.prompt_hash === "string" ? pass.prompt_hash : null;
  return {
    passNo: pass.pass_no,
    kind,
    recordedPromptHash: recorded,
    currentPromptHash: kind ? currentPrompts[kind] : null,
    matchesCurrentCode: kind ? recorded === currentPrompts[kind] : null,
  };
});
const recordedMeta = (verdict?.model_and_run ?? {}) as Record<string, unknown>;
const currentModel = createModelClient(config).describe();
const recordedModelId = recordedMeta.modelId ?? null;
const recordedModelVersion = recordedMeta.modelVersion ?? null;
const recordedTemperature = (recordedMeta.settings as { temperature?: unknown } | undefined)?.temperature ?? null;

log("recorded", {
  jobId,
  jobState: job?.state ?? null,
  stopReason: verdict?.stop_reason ?? job?.last_stop_reason ?? null,
  verdictStatus: verdict?.status ?? null,
  gateOutcome: verdict?.gate_outcome ?? null,
  passes: passes.length,
  packetHash: packet?.packet_hash ?? null,
});

writeJson(outDir, "readback.json", {
  job,
  packet,
  passes,
  verdict,
  finding,
  provenance: {
    mode: captureJobId ? "capture" : "live",
    promptChecks,
    allPromptHashesMatchCurrentCode: promptChecks.every((c) => c.matchesCurrentCode === true),
    recordedModelId,
    recordedModelVersion,
    recordedTemperature,
    configuredModelId: currentModel.modelId,
    configuredModelVersion: currentModel.modelVersion,
    configuredTemperature: currentModel.settings.temperature,
    modelMatchesConfig:
      recordedModelId === currentModel.modelId &&
      recordedModelVersion === currentModel.modelVersion &&
      recordedTemperature === currentModel.settings.temperature,
  },
});

// ---- 5 · say what happened --------------------------------------------------
console.log("");
console.log(`job         ${jobId}  ${String(job?.state ?? "(missing)")}  attempts ${String(job?.attempts ?? "?")}`);
console.log(`stop reason ${String(verdict?.stop_reason ?? job?.last_stop_reason ?? "(none recorded)")}  passes ${passes.length}`);
console.log(`packet      ${String(packet?.packet_hash ?? "(none)")}`);
console.log(
  `verdict     ${String(verdict?.status ?? "(none)")}  gate ${String(verdict?.gate_outcome ?? "(none)")}  ` +
    `citations ${Array.isArray(verdict?.evidence) ? verdict.evidence.length : 0}`,
);
if (verdict?.reason) console.log(`reason      ${String(verdict.reason)}`);
if (verdict?.model_and_run) {
  const meta = verdict.model_and_run as Record<string, unknown>;
  console.log(`model       ${String(meta.modelId ?? "?")} ${String(meta.modelVersion ?? "")}  ${String(meta.durationMs ?? "?")} ms`);
}
for (const pass of passes) {
  console.log(
    `pass ${String(pass.pass_no)}      parsedOk=${String(pass.parsed_ok)} stop=${String(pass.stop_reason ?? "-")} ${String(pass.duration_ms ?? "?")} ms`,
  );
}
for (const check of promptChecks) {
  console.log(
    `prompt p${String(check.passNo)}    ${check.matchesCurrentCode === null ? "not comparable" : check.matchesCurrentCode ? "matches current code" : "DIFFERS from current code"}`,
  );
}
console.log(
  `model       recorded ${String(recordedModelId)} (${String(recordedModelVersion)}, temp ${String(recordedTemperature)}) ` +
    `vs configured ${currentModel.modelId} (temp ${currentModel.settings.temperature})`,
);
console.log(
  `            ${recordedModelId === currentModel.modelId && recordedModelVersion === currentModel.modelVersion && recordedTemperature === currentModel.settings.temperature ? "match" : "MISMATCH"}`,
);
console.log(`\nwrote ${outDir}`);

// ---- 6 · degraded mode: assert the shape NFR-04 promises --------------------
if (flag("expect-unavailable")) {
  // Works in both modes: the assertion is about the recorded shape, not about
  // which process ran it. A capture of a job the deployed worker ran while the
  // model was down is exactly the evidence NFR-04 wants.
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

process.exit(job?.state === "failed" || (outcome !== null && outcome.state === "failed") ? 1 : 0);
