import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkerMonitor } from "./state.js";

/**
 * Internal, read-only UI over what the worker is doing.
 *
 *   GET /                 the page (apps/worker/ui/index.html, app.js, style.css)
 *   GET /api/state        this process: current job, its stages, model calls, recent traces
 *   GET /api/queue        queued and running jobs, from the database
 *   GET /api/jobs         finished jobs, newest first, from the database
 *   GET /api/job/:id      one job with its passes, verdict, packet and finding
 *
 * Read-only by construction: only GET is answered, and every database call
 * is a `select`. The worker's client uses the service-role key, which bypasses
 * RLS, so the server binds to 127.0.0.1 only and must never be exposed. Use an
 * SSH tunnel to look at it from another machine.
 */

const UI_DIR = new URL("../../ui/", import.meta.url);
const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_COLUMNS =
  "id, workspace_id, criterion_node_id, base_commit, head_commit, state, attempts, priority, enqueued_at, started_at, finished_at, last_stop_reason, last_error, criterion_version, criterion_text, idempotency_key, " +
  "criterion:nodes!verification_jobs_criterion_node_id_fkey(external_id, status, version), workspace:workspaces(slug, name)";

export interface MonitorServerOptions {
  client: SupabaseClient;
  monitor: WorkerMonitor;
  port: number;
  host?: string;
  logger?: (message: string, fields?: Record<string, unknown>) => void;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

async function rows<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as T;
}

async function queue(client: SupabaseClient) {
  return rows(
    client
      .from("verification_jobs")
      .select(JOB_COLUMNS)
      .in("state", ["queued", "running"])
      .order("state", { ascending: false })
      .order("priority", { ascending: false })
      .order("enqueued_at", { ascending: true })
      .limit(200),
    "queue",
  );
}

async function finished(client: SupabaseClient, limit: number, state: string | null) {
  let query = client.from("verification_jobs").select(JOB_COLUMNS);
  query = state ? query.eq("state", state) : query.in("state", ["succeeded", "failed", "cancelled"]);
  return rows(query.order("finished_at", { ascending: false, nullsFirst: false }).limit(limit), "jobs");
}

async function jobDetail(client: SupabaseClient, id: string) {
  const job = await rows(client.from("verification_jobs").select(JOB_COLUMNS).eq("id", id).maybeSingle(), "job");
  if (!job) return null;
  const passes = await rows(client.from("verifier_passes").select("*").eq("job_id", id).order("pass_no"), "passes");
  const verdicts = await rows<Record<string, unknown>[]>(client.from("verdicts").select("*").eq("job_id", id), "verdicts");
  const packetIds = [...new Set(verdicts.map((v) => v.packet_id as string).filter(Boolean))];
  const packets = packetIds.length ? await rows(client.from("context_packets").select("*").in("id", packetIds), "packets") : [];
  const verdictIds = verdicts.map((v) => v.id as string);
  const findings = verdictIds.length
    ? await rows(client.from("findings").select("id, kind, state, severity, annotation, created_at, verdict_id").in("verdict_id", verdictIds), "findings")
    : [];
  return { job, passes, verdicts, packets, findings };
}

async function handle(req: IncomingMessage, res: ServerResponse, opts: MonitorServerOptions): Promise<void> {
  if (req.method !== "GET") {
    res.writeHead(405, { allow: "GET" });
    res.end("read-only");
    return;
  }
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;

  const asset = STATIC[path];
  if (asset) {
    const body = await readFile(new URL(asset.file, UI_DIR));
    res.writeHead(200, { "content-type": asset.type, "cache-control": "no-store" });
    res.end(body);
    return;
  }
  if (path === "/api/state") return send(res, 200, opts.monitor.snapshot());
  if (path === "/api/queue") return send(res, 200, { now: new Date().toISOString(), jobs: await queue(opts.client) });
  if (path === "/api/jobs") {
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 500);
    const state = url.searchParams.get("state");
    const allowed = state && ["succeeded", "failed", "cancelled"].includes(state) ? state : null;
    return send(res, 200, { now: new Date().toISOString(), jobs: await finished(opts.client, limit, allowed) });
  }
  const match = /^\/api\/job\/([^/]+)$/.exec(path);
  if (match) {
    const id = match[1]!;
    if (!UUID.test(id)) return send(res, 400, { error: "not a job id" });
    const detail = await jobDetail(opts.client, id);
    return detail ? send(res, 200, detail) : send(res, 404, { error: "no such job" });
  }
  send(res, 404, { error: "not found" });
}

export function startMonitorServer(opts: MonitorServerOptions): Server {
  const host = opts.host ?? "127.0.0.1";
  const log = opts.logger ?? (() => {});
  const server = createServer((req, res) => {
    handle(req, res, opts).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (!res.headersSent) send(res, 500, { error: message });
      else res.end();
    });
  });
  server.on("error", (error) => log("monitor UI unavailable", { error: error.message, port: opts.port }));
  server.listen(opts.port, host, () => log("monitor UI listening", { url: `http://${host}:${opts.port}/` }));
  return server;
}
