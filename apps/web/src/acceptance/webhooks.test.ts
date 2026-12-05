/**
 * Acceptance checks of chapter 4, driven through the real webhook route with an
 * in-memory database stand-in. No live provider or database is involved.
 *
 * FR-01  A test webhook from each source produces one normalised record in the
 *        event log.
 * FR-15  Replaying the same event does not create a second finding.
 */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";
import { jiraIssueWebhook } from "@/lib/integrations/jira-webhook.fixture";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ admin: () => fake.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));

const { POST } = await import("@/app/api/webhooks/[provider]/[workspaceId]/route");

const WS = "ws-1";
const SECRET = "acceptance-secret";
const SHA = "b".repeat(40);

const sign = (body: string) => `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;

const sources = {
  github: () => {
    const body = JSON.stringify({
      after: SHA,
      repository: { full_name: "acme/shop" },
      sender: { login: "dev" },
      commits: [{ id: SHA, message: "UNI-42 apply discount" }],
    });
    return { body, headers: { "x-github-event": "push", "x-github-delivery": "gh-1", "x-hub-signature-256": sign(body) } };
  },
  jira: () => {
    const body = JSON.stringify(jiraIssueWebhook());
    return { body, headers: { "x-atlassian-webhook-identifier": "jira-1", "x-hub-signature": sign(body) } };
  },
  figma: () => {
    const body = JSON.stringify({
      passcode: SECRET,
      event_type: "FILE_VERSION_UPDATE",
      id: "figma-1",
      file_key: "FILEKEY",
      version_id: "v2",
      timestamp: "2026-12-01T10:00:00Z",
      user: { handle: "designer" },
    });
    return { body, headers: {} as Record<string, string> };
  },
};

type Source = keyof typeof sources;

async function send(provider: Source) {
  const { body, headers } = sources[provider]();
  const request = new Request(`http://localhost/api/webhooks/${provider}/${WS}`, { method: "POST", body, headers });
  const response = await POST(request as never, { params: Promise.resolve({ provider, workspaceId: WS }) });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

function world(tables: Record<string, Record<string, unknown>[]> = {}, ticket: Record<string, unknown> = { kind: "ticket", skipped: true }) {
  fake = fakeSupabase({
    tables: {
      integration_connections: (["github", "jira", "figma"] as const).map((provider) => ({
        workspace_id: WS,
        provider,
        webhook_secret_ciphertext: SECRET,
      })),
      integration_apps: [],
      integration_deliveries: [],
      events: [],
      checkpoints: [],
      ...tables,
    },
    unique: { findings: ["idempotency_key"] },
    rpc: { ingest_jira_issue: () => ticket },
  });
}

describe("FR-01: one normalised record per webhook, from each source", () => {
  beforeEach(() => world());

  it.each(["github", "jira", "figma"] as const)("%s", async (provider) => {
    const response = await send(provider);
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    expect(fake.tables.events).toHaveLength(1);
    const [event] = fake.tables.events;
    expect(event).toMatchObject({ workspace_id: WS, source_tool: provider, schema_version: 1 });
    for (const field of ["event_id", "vendor_delivery_id", "entity_type", "entity_id", "action", "actor", "occurred_at", "received_at", "raw_hash"]) {
      expect(event![field], field).toBeTruthy();
    }
  });

  it("holds exactly three records after all three, and still three after each is redelivered", async () => {
    for (const provider of ["github", "jira", "figma"] as const) await send(provider);
    for (const provider of ["github", "jira", "figma"] as const) await send(provider);
    expect(fake.tables.events!.map((e) => e.source_tool).sort()).toEqual(["figma", "github", "jira"]);
  });

  it("stores nothing when the signature is wrong", async () => {
    const { body, headers } = sources.github();
    const request = new Request("http://localhost/x", { method: "POST", body: `${body} `, headers });
    const response = await POST(request as never, { params: Promise.resolve({ provider: "github", workspaceId: WS }) });
    expect(response.status).toBe(401);
    expect(fake.tables.events).toEqual([]);
  });
});

describe("FR-15: replaying the triggering webhook creates no second finding", () => {
  it("Rule 2 through the webhook route", async () => {
    const moved = "2026-11-10T00:00:00.000Z";
    world(
      {
        rules: [{ id: "RULE_2", version: 1, grace_period_hours: 0, severity: "medium", active: true,
          notify: { channels: ["in_app"], roles: ["developer"], hops: 2, template: "rule_2_workflow_state_inconsistency" } }],
        nodes: [
          { id: "pr", workspace_id: WS, type: "PullRequest", external_id: "acme/shop#7", status: "merged", last_modified: moved, payload: {} },
          { id: "ticket", workspace_id: WS, type: "Ticket", external_id: "UNI-42", status: "In Progress", last_modified: moved, valid_to: null,
            payload: { statusCategory: "indeterminate" } },
        ],
        edges: [{ id: "tracks", from_id: "pr", to_id: "ticket", type: "TRACKS", link_state: "active", valid_to: null }],
        workspaces: [{ id: WS, workflow_state_map: { acceptableAfterMerge: [] } }],
        checkpoints: [{ workspace_id: WS, source_tool: "jira", resource_id: "UNI", source_stale: false }],
        findings: [],
        notifications: [],
        routing_outcomes: [],
        person_identities: [],
        workspace_members: [],
      },
      // Worst case: the database function reports the ticket again on replay.
      { kind: "ticket", nodeId: "ticket" },
    );
    const first = await send("jira");
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(fake.tables.findings).toHaveLength(1);
    const second = await send("jira");
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect(second.json.findingsCreated).toBe(0);
    expect(fake.tables.findings).toHaveLength(1);
    expect(fake.tables.events).toHaveLength(1);
  });
});
