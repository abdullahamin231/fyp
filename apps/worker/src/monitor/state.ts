/**
 * In-memory record of what this worker process is doing right now.
 *
 * The runner reports each stage of a job here (claim, evidence, packet, model
 * calls, passes, gate, persistence), and the monitor server serves a snapshot
 * of it to the internal UI. Nothing here is written to the database and
 * nothing here changes how a job runs: every method is a plain record, and a
 * failure inside the monitor must never fail a job (callers use `safely`).
 *
 * Only this process's state lives here. The queue and the history of finished
 * jobs are read from the database by the server, so they are correct across
 * restarts and across several workers.
 */

export type StageName =
  | "claimed"
  | "criterion_loaded"
  | "evidence_enrichment"
  | "evidence_loaded"
  | "packet_built"
  | "verifier_loop"
  | "gate"
  | "persisted"
  | "finished";

export interface StageEvent {
  stage: StageName;
  at: string;
  /** Wall time since the previous stage, in milliseconds. */
  sinceStartMs: number;
  data?: unknown;
}

export interface ModelCallRecord {
  index: number;
  startedAt: string;
  durationMs: number | null;
  timeoutMs: number;
  prompt: string;
  /** Raw model text exactly as returned, or `null` while the call is running or when it failed. */
  rawOutput: string | null;
  error: string | null;
}

export interface JobTrace {
  jobId: string;
  startedAt: string;
  finishedAt: string | null;
  /** `running` until the runner reports an end state. */
  state: "running" | "succeeded" | "failed" | "cancelled";
  currentStage: StageName;
  job: unknown;
  stages: StageEvent[];
  modelCalls: ModelCallRecord[];
  outcome: unknown | null;
  error: string | null;
}

export interface WorkerInfo {
  pid: number;
  startedAt: string;
  model: unknown;
  provider: string;
  evidenceProvider: string;
  settings: unknown;
}

export interface MonitorSnapshot {
  now: string;
  worker: WorkerInfo | null;
  loop: { lastClaimAt: string | null; lastClaimEmpty: boolean | null; claims: number; emptyClaims: number; lastError: string | null };
  current: JobTrace | null;
  /** The last few traces this process ran, newest first, with everything they recorded. */
  recent: JobTrace[];
}

const RECENT_LIMIT = 25;
/** Prompts and outputs are kept whole up to this size, then cut with a marker. */
const MAX_TEXT = 200_000;

function clip(text: string): string {
  return text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT)}\n… [cut by monitor: ${text.length - MAX_TEXT} more characters]`;
}

/** Turn Maps, Sets and Errors into plain JSON so the snapshot can be served as is. */
export function toPlain(value: unknown, depth = 0): unknown {
  if (depth > 12) return "[too deep]";
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [String(k), toPlain(v, depth + 1)]));
  if (value instanceof Set) return [...value].map((v) => toPlain(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.map((v) => toPlain(v, depth + 1));
  if (typeof value === "string") return clip(value);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, toPlain(v, depth + 1)]));
  }
  return value;
}

export class WorkerMonitor {
  private worker: WorkerInfo | null = null;
  private current: JobTrace | null = null;
  private recent: JobTrace[] = [];
  private loop = { lastClaimAt: null as string | null, lastClaimEmpty: null as boolean | null, claims: 0, emptyClaims: 0, lastError: null as string | null };
  private startMs = 0;

  setWorker(info: Omit<WorkerInfo, "pid" | "startedAt">): void {
    this.worker = { pid: process.pid, startedAt: new Date().toISOString(), ...info, settings: toPlain(info.settings) };
  }

  claimAttempt(found: boolean): void {
    this.loop.lastClaimAt = new Date().toISOString();
    this.loop.lastClaimEmpty = !found;
    if (found) this.loop.claims += 1;
    else this.loop.emptyClaims += 1;
  }

  loopError(message: string): void {
    this.loop.lastError = message;
  }

  startJob(jobId: string, job: unknown): void {
    this.startMs = Date.now();
    this.current = {
      jobId,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      state: "running",
      currentStage: "claimed",
      job: toPlain(job),
      stages: [{ stage: "claimed", at: new Date().toISOString(), sinceStartMs: 0, data: toPlain(job) }],
      modelCalls: [],
      outcome: null,
      error: null,
    };
  }

  stage(stage: StageName, data?: unknown): void {
    if (!this.current) return;
    this.current.currentStage = stage;
    this.current.stages.push({ stage, at: new Date().toISOString(), sinceStartMs: Date.now() - this.startMs, data: toPlain(data) });
  }

  modelCallStarted(prompt: string, timeoutMs: number): number {
    if (!this.current) return -1;
    const index = this.current.modelCalls.length;
    this.current.modelCalls.push({ index, startedAt: new Date().toISOString(), durationMs: null, timeoutMs, prompt: clip(prompt), rawOutput: null, error: null });
    return index;
  }

  modelCallEnded(index: number, result: { text?: string; durationMs: number; error?: string }): void {
    const call = this.current?.modelCalls[index];
    if (!call) return;
    call.durationMs = result.durationMs;
    call.rawOutput = result.text === undefined ? null : clip(result.text);
    call.error = result.error ?? null;
  }

  endJob(state: JobTrace["state"], outcome: unknown, error?: string): void {
    if (!this.current) return;
    this.current.state = state;
    this.current.finishedAt = new Date().toISOString();
    this.current.outcome = toPlain(outcome);
    this.current.error = error ?? null;
    this.current.stages.push({ stage: "finished", at: this.current.finishedAt, sinceStartMs: Date.now() - this.startMs, data: { state, error: error ?? null } });
    this.recent.unshift(this.current);
    this.recent = this.recent.slice(0, RECENT_LIMIT);
    this.current = null;
  }

  snapshot(): MonitorSnapshot {
    return { now: new Date().toISOString(), worker: this.worker, loop: { ...this.loop }, current: this.current, recent: this.recent };
  }
}

/** Run a monitor call without ever letting it break the job it observes. */
export function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    // The monitor is diagnostic only.
  }
}
