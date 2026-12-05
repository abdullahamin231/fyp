/**
 * Chapter 4 acceptance checks that need the real schema (PGlite with the full
 * migration chain).
 *
 * FR-07  A ticket with three criteria yields three independently verifiable
 *        units.
 * FR-03  A finding reopened after a newer version arrives still resolves to the
 *        version it originally cited. Covers verdict findings only: a rule
 *        finding records no snapshot (nothing writes `finding_evidence`).
 */
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite, type PGliteInterface } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations");
const WS = "11111111-1111-4111-8111-111111111111";
const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);

let template: PGlite;
let db: PGliteInterface;

beforeAll(async () => {
  template = new PGlite();
  await template.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create role anon; create role authenticated; create role service_role;
  `);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await template.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  }
  await template.query("insert into workspaces (id, name, slug) values ($1, 'Demo', 'demo')", [WS]);
}, 60_000);

beforeEach(async () => { db = await template.clone(); });
afterEach(async () => { await db.close(); });
afterAll(async () => { await template.close(); });

let clock = Date.parse("2026-10-17T10:00:00Z");
let deliveries = 0;

async function deliver(criteria: string[]) {
  clock += 60_000;
  const at = new Date(clock).toISOString();
  const eventId = `jira:acceptance-${++deliveries}`;
  await db.query(
    `insert into events (event_id, vendor_delivery_id, workspace_id, source_tool, entity_type, entity_id, action, actor, occurred_at, raw_hash)
     values ($1, $1, $2, 'jira', 'ticket', 'UNI-42', 'jira:issue_updated', 'jira', $3, 'hash')`,
    [eventId, WS, at],
  );
  const issue = {
    key: "UNI-42", kind: "ticket", version: at, occurredAt: at, status: "In Progress", owner: "Owner",
    payload: { key: "UNI-42", summary: "Discounts", text: "Discounts", status: "In Progress", statusCategory: "indeterminate", url: null },
    criteria: { texts: criteria, source: "description", resolver: "jira:description" },
  };
  const { rows } = await db.query<{ r: { nodeId: string } }>("select public.ingest_jira_issue($1, $2, $3::jsonb) as r", [WS, eventId, JSON.stringify(issue)]);
  return rows[0]!.r;
}

async function trackByPullRequest(ticketNodeId: string) {
  const { rows } = await db.query<{ id: string }>(
    `insert into nodes (workspace_id, type, external_id, version, status, payload)
     values ($1, 'PullRequest', 'acme/store#7', $2, 'open', '{"repo": "acme/store", "number": 7}') returning id`,
    [WS, HEAD],
  );
  await db.query("insert into edges (from_id, to_id, type, source_class, resolver) values ($1, $2, 'TRACKS', 'observed', 'explicit-reference')", [rows[0]!.id, ticketNodeId]);
  await db.query(
    "insert into integration_deliveries (workspace_id, provider, vendor_delivery_id, raw_payload) values ($1, 'github', 'gh-1', $2::jsonb)",
    [WS, JSON.stringify({ action: "opened", number: 7, repository: { full_name: "acme/store" }, pull_request: { number: 7, base: { sha: BASE }, head: { sha: HEAD } } })],
  );
}

const THREE = ["total drops by the percentage", "receipt matches checkout", "unknown codes change nothing"];

async function jobs() {
  const { rows } = await db.query<{ id: string; node: string; external_id: string; criterion_text: string; state: string }>(
    `select j.id, n.id as node, n.external_id, j.criterion_text, j.state
       from verification_jobs j join nodes n on n.id = j.criterion_node_id order by n.external_id`,
  );
  return rows;
}

describe("FR-07: three criteria, three independently verifiable units", () => {
  it("creates three criterion nodes, each with its own queued job", async () => {
    const first = await deliver(["placeholder"]);
    await trackByPullRequest(first.nodeId);
    await deliver(THREE);

    const live = (await db.query<{ n: number }>("select count(*)::int as n from nodes where type = 'Criterion' and valid_to is null")).rows[0]!.n;
    expect(live).toBe(3);
    const queued = (await jobs()).filter((j) => j.state === "queued");
    expect(queued.map((j) => j.criterion_text)).toEqual(THREE);
    expect(new Set(queued.map((j) => j.node)).size).toBe(3);
  });

  it("lets one unit finish without affecting the other two", async () => {
    const first = await deliver(["placeholder"]);
    await trackByPullRequest(first.nodeId);
    await deliver(THREE);
    const [one] = (await jobs()).filter((j) => j.state === "queued");
    await db.query("update verification_jobs set state = 'running' where id = $1", [one!.id]);
    await db.query("select public.finish_verification_job($1, 'failed', null, 'acceptance')", [one!.id]);
    expect((await jobs()).filter((j) => j.state === "queued")).toHaveLength(2);
  });
});

describe("FR-03: a verdict finding still resolves to what it cited", () => {
  it("keeps the packet and criterion version after a newer version arrives and the finding is reopened", async () => {
    const first = await deliver(["placeholder"]);
    await trackByPullRequest(first.nodeId);
    await deliver(["total drops by the percentage"]);
    const [job] = (await jobs()).filter((j) => j.state === "queued");
    await db.query("update verification_jobs set state = 'running' where id = $1", [job!.id]);

    const packetId = randomUUID();
    const manifest = { slots: [{ slot: "REQUIREMENT_TEXT", included: [{ id: "REQ#1", content: job!.criterion_text }] }] };
    await db.query(
      `insert into context_packets (id, criterion_node_id, base_commit, head_commit, token_budget, slot_budgets, manifest, prompt_hash, packet_hash)
       values ($1, $2, $3, $4, 8000, '{}', $5::jsonb, $6, $7)`,
      [packetId, job!.node, BASE, HEAD, JSON.stringify(manifest), "c".repeat(64), "d".repeat(64)],
    );
    const verdict = {
      id: randomUUID(), packet_id: packetId, status: "INSUFFICIENT_EVIDENCE", evidence: [], reason: "no evidence",
      missing_evidence: "a test", divergence_tag: null, freshness_state: "CURRENT", review_required: true, reason_code: "MISSING_TEST",
      pass_count: 1, stop_reason: "NO_APPLICABLE_EVIDENCE", gate_outcome: "PASSED", model_and_run: {},
    };
    const done = (await db.query<{ r: { findingId: string } }>("select public.complete_verification_job($1, $2::jsonb, 'finding') as r", [job!.id, JSON.stringify(verdict)])).rows[0]!.r;

    const cited = async () => (await db.query(
      `select p.manifest, p.packet_hash, p.base_commit, p.head_commit, j.criterion_version, j.criterion_text
         from findings f join verdicts v on v.id = f.verdict_id join context_packets p on p.id = v.packet_id
         join verification_jobs j on j.id = v.job_id where f.id = $1`,
      [done.findingId],
    )).rows[0];
    const before = await cited();

    await db.query("update findings set state = 'resolved' where id = $1", [done.findingId]);
    await deliver(["total drops by the percentage, rounded"]);
    await db.query("update findings set state = 'open' where id = $1", [done.findingId]);

    expect(await cited()).toEqual(before);
    expect(before).toMatchObject({ criterion_text: "total drops by the percentage" });
    await expect(db.query("update context_packets set manifest = '{}' where id = $1", [packetId])).rejects.toThrow(/append-only|immutable/);
  });
});
