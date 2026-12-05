import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";

process.env.INTEGRATION_ENCRYPTION_KEY = "test-key";
let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ admin: () => fake.client }));

const { reconcileJiraWorkspace, searchUpdatedIssues } = await import("./jira-reconcile");

const WS = "ws-1";
const issue = (key: string, updated: string) => ({
  key,
  self: `https://acme.atlassian.net/rest/api/3/issue/${key}`,
  fields: { summary: `${key} summary`, description: null, labels: [], status: { name: "To Do", statusCategory: { key: "new" } }, assignee: null, updated },
});

describe("Jira reconciliation", () => {
  it("replays only issues whose update the graph has not recorded, through the webhook ingest", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [{ id: "t1", workspace_id: WS, type: "Ticket", external_id: "UNI-1", version: "2026-10-19T10:00:00.000+0000", valid_to: null }],
      },
      rpc: { ingest_jira_issue: (args) => ({ kind: "ticket", nodeId: `node-${String((args.p_issue as { key: string }).key)}` }) },
    });
    const result = await reconcileJiraWorkspace(WS, {
      search: async () => [issue("UNI-1", "2026-10-19T10:00:00.000+0000"), issue("UNI-2", "2026-10-19T11:00:00.000+0000")],
    });
    expect(result.seen).toBe(2);
    expect(result.replayed.map((r) => r.key)).toEqual(["UNI-2"]);
    const ingest = fake.rpcCalls.find((c) => c.name === "ingest_jira_issue")!;
    expect(ingest.args.p_event_id).toEqual(expect.any(String));
    expect(fake.tables.integration_deliveries).toEqual([expect.objectContaining({ vendor_delivery_id: "reconcile:UNI-2@2026-10-19T11:00:00.000+0000" })]);
    expect(fake.tables.events).toEqual([expect.objectContaining({ event_id: ingest.args.p_event_id, entity_id: "UNI-2" })]);
    expect(fake.tables.checkpoints).toEqual([
      expect.objectContaining({
        workspace_id: WS,
        source_tool: "jira",
        resource_id: "UNI",
        last_event_id: ingest.args.p_event_id,
        last_state_at: "2026-10-19T11:00:00.000Z",
        source_stale: false,
      }),
    ]);
  });

  it("marks a failing project stale, keeps its watermark, and carries on with the next", async () => {
    const watermark = { workspace_id: WS, source_tool: "jira", resource_id: "BAD", last_event_id: "e-old", last_state_at: "2026-10-01T00:00:00Z", last_success_at: "2026-10-01T00:00:01Z", source_stale: false };
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [],
        checkpoints: [watermark],
      },
      rpc: {
        ingest_jira_issue: (args) => {
          const key = (args.p_issue as { key: string }).key;
          if (key.startsWith("BAD")) throw new Error("ingest exploded");
          return { kind: "ticket", nodeId: `node-${key}` };
        },
      },
    });
    const result = await reconcileJiraWorkspace(WS, {
      search: async () => [issue("BAD-1", "2026-10-19T10:00:00.000+0000"), issue("BAD-2", "2026-10-19T10:30:00.000+0000"), issue("UNI-2", "2026-10-19T11:00:00.000+0000")],
    });
    expect(result.errors).toEqual([{ projectKey: "BAD", error: expect.stringContaining("ingest exploded") }]);
    expect(result.replayed.map((r) => r.key)).toEqual(["UNI-2"]);
    expect(fake.tables.checkpoints).toEqual([
      { ...watermark, source_stale: true, stale_reason: expect.stringContaining("ingest exploded"), stale_since: expect.any(String) },
      expect.objectContaining({ resource_id: "UNI", source_stale: false }),
    ]);
  });

  it("clears a stale project once a pass over it succeeds with nothing new", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [{ id: "t1", workspace_id: WS, type: "Ticket", external_id: "UNI-1", version: "2026-10-19T10:00:00.000+0000", valid_to: null }],
        checkpoints: [{ workspace_id: WS, source_tool: "jira", resource_id: "UNI", last_event_id: "e1", source_stale: true, stale_reason: "x", stale_since: "2026-10-19T00:00:00Z" }],
      },
    });
    await reconcileJiraWorkspace(WS, { search: async () => [issue("UNI-1", "2026-10-19T10:00:00.000+0000")] });
    expect(fake.tables.checkpoints[0]).toMatchObject({ source_stale: false, stale_reason: null, stale_since: null, last_event_id: "e1" });
  });

  it("leaves checkpoints alone when the graph already has every update", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [{ id: "t1", workspace_id: WS, type: "Ticket", external_id: "UNI-1", version: "2026-10-19T10:00:00.000+0000", valid_to: null }],
      },
    });
    await reconcileJiraWorkspace(WS, { search: async () => [issue("UNI-1", "2026-10-19T10:00:00.000+0000")] });
    expect(fake.tables.checkpoints ?? []).toEqual([]);
  });
});

describe("a failed Jira search (FR-16)", () => {
  const ticket = { id: "t1", workspace_id: WS, type: "Ticket", external_id: "UNI-1", version: "2026-10-19T10:00:00.000+0000", valid_to: null };

  it("marks every known project stale, and the next successful search clears it", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [ticket],
        checkpoints: [{ workspace_id: WS, source_tool: "jira", resource_id: "OPS", last_event_id: "e1", source_stale: false }],
      },
    });
    await expect(reconcileJiraWorkspace(WS, { search: async () => { throw new Error("Jira search returned 503"); } })).rejects.toThrow("503");
    expect(fake.tables.checkpoints.map((c) => [c.resource_id, c.source_stale]).sort()).toEqual([["OPS", true], ["UNI", true]]);

    await reconcileJiraWorkspace(WS, { search: async () => [] });
    expect(fake.tables.checkpoints.every((c) => c.source_stale === false)).toBe(true);
    expect(fake.tables.checkpoints.find((c) => c.resource_id === "OPS")).toMatchObject({ last_event_id: "e1" });
  });

  it("does not clear a project that went stale for another reason", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [],
        checkpoints: [{ workspace_id: WS, source_tool: "jira", resource_id: "BAD", source_stale: true, stale_reason: "ingest exploded" }],
      },
    });
    await reconcileJiraWorkspace(WS, { search: async () => [] });
    expect(fake.tables.checkpoints[0]).toMatchObject({ source_stale: true });
  });
});

describe("edits missed between passes (NFR-02)", () => {
  it("records each earlier change from the changelog once, and applies only the current state", async () => {
    fake = fakeSupabase({
      tables: {
        integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
        nodes: [{ id: "t1", workspace_id: WS, type: "Ticket", external_id: "UNI-1", version: "2026-10-19T10:00:00.000+0000", valid_to: null }],
      },
      rpc: { ingest_jira_issue: () => ({ kind: "ticket", nodeId: "t1" }) },
    });
    const history = (id: string, created: string) => ({ id, created, author: { accountId: "acc" }, items: [{ field: "summary" }] });
    const changed = {
      ...issue("UNI-1", "2026-10-19T13:00:00.000+0000"),
      changelog: { histories: [
        history("100", "2026-10-19T09:00:00.000+0000"), // already covered by the stored version
        history("101", "2026-10-19T11:00:00.000+0000"),
        history("102", "2026-10-19T12:00:00.000+0000"),
        history("103", "2026-10-19T13:00:00.000+0000"), // the current state
      ] },
    };
    const pass = () => reconcileJiraWorkspace(WS, { search: async () => [changed] });
    await pass();
    expect(fake.tables.integration_deliveries.map((d) => d.vendor_delivery_id)).toEqual([
      "reconcile-history:UNI-1:101", "reconcile-history:UNI-1:102", "reconcile:UNI-1@2026-10-19T13:00:00.000+0000",
    ]);
    expect(fake.tables.events).toHaveLength(3);
    expect(fake.rpcCalls.filter((c) => c.name === "ingest_jira_issue")).toHaveLength(1);
    await pass();
    expect(fake.tables.events).toHaveLength(3);
  });
});

describe("enhanced JQL search", () => {
  it("follows nextPageToken, and stops on a repeated token even if isLast never flips", async () => {
    const urls: string[] = [];
    const pages = [
      { issues: [issue("UNI-1", "a")], nextPageToken: "t1", isLast: false },
      { issues: [issue("UNI-2", "b")], nextPageToken: "t1", isLast: false },
    ];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(pages[urls.length - 1]));
    }) as unknown as typeof fetch;
    const issues = await searchUpdatedIssues("tok", "cloud-1", { windowMinutes: 60, extraFields: ["customfield_10045"] }, fetchImpl);
    expect(issues.map((i) => i.key)).toEqual(["UNI-1", "UNI-2"]);
    expect(urls).toHaveLength(2);
    const first = new URL(urls[0]!);
    expect(first.pathname).toBe("/ex/jira/cloud-1/rest/api/3/search/jql");
    expect(first.searchParams.get("jql")).toBe("updated >= -60m ORDER BY updated ASC");
    expect(first.searchParams.get("fields")).toContain("customfield_10045");
    expect(first.searchParams.get("expand")).toBe("changelog");
    expect(new URL(urls[1]!).searchParams.get("nextPageToken")).toBe("t1");
  });
});
