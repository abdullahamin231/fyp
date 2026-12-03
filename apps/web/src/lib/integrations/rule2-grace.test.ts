import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";
import { evaluateWorkflowRule, sweepWorkflowRule } from "./pipeline";

process.env.INTEGRATION_ENCRYPTION_KEY = "test-key";
let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ admin: () => fake.client }));

const { reconcileJiraWorkspace } = await import("./jira-reconcile");

const WS = "ws-1";
const MOVED_AT = "2026-11-10T00:00:00.000Z";
const NOTIFY = { channels: ["in_app"], roles: ["developer"], hops: 2, template: "rule_2_workflow_state_inconsistency" };

const pr = (id: string, status = "merged", workspace = WS) => ({
  id, workspace_id: workspace, type: "PullRequest", external_id: `#${id}`, status, last_modified: MOVED_AT, payload: {},
});
const ticket = (id: string, category = "indeterminate", workspace = WS) => ({
  id, workspace_id: workspace, type: "Ticket", external_id: id, status: category === "done" ? "Done" : "In Progress",
  version: "2026-11-10T00:00:00.000+0000", valid_to: null, last_modified: MOVED_AT, payload: { statusCategory: category },
});
const tracks = (from_id: string, to_id: string, link_state = "active") => ({
  id: `${from_id}-${to_id}`, from_id, to_id, type: "TRACKS", link_state, valid_to: null,
});

const jiraCheckpoint = (stale = false, project = "UNI", workspace = WS) => ({
  workspace_id: workspace, source_tool: "jira", resource_id: project, source_stale: stale,
});

function world(
  options: {
    grace?: number | null;
    nodes?: Record<string, unknown>[];
    edges?: Record<string, unknown>[];
    checkpoints?: Record<string, unknown>[];
  } = {},
) {
  fake = fakeSupabase({
    tables: {
      rules: [{ id: "RULE_2", version: 1, grace_period_hours: options.grace === undefined ? 4 : options.grace, severity: "medium", active: true, notify: NOTIFY }],
      nodes: options.nodes ?? [pr("pr"), ticket("UNI-1")],
      edges: options.edges ?? [tracks("pr", "UNI-1")],
      integration_apps: [{ workspace_id: WS, provider: "jira", criteria_field: null }],
      findings: [],
      notifications: [],
      routing_outcomes: [],
      checkpoints: options.checkpoints ?? [jiraCheckpoint()],
    },
    unique: { findings: ["idempotency_key"] },
  });
}

const at = (hoursAfterMove: number) => vi.setSystemTime(Date.parse(MOVED_AT) + hoursAfterMove * 3_600_000);

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("Rule 2 grace period", () => {
  it("raises nothing for a transition inside the window", async () => {
    world();
    at(3);
    expect(await evaluateWorkflowRule(fake.client as never, "pr")).toBe(0);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toEqual([]);
  });

  it("raises exactly one finding when swept after the window", async () => {
    world();
    at(5);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(fake.tables.findings).toEqual([
      expect.objectContaining({ idempotency_key: "RULE_2:1:pr:UNI-1:merged_not_done", subject_node_id: "UNI-1" }),
    ]);
    expect(fake.tables.routing_outcomes).toHaveLength(1);
  });

  it("raises one finding however often it is swept", async () => {
    world();
    at(5);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toHaveLength(1);
    expect(fake.tables.routing_outcomes).toHaveLength(1);
  });

  it("reaches a ticket that never updates again, which reconciliation does not replay", async () => {
    world({ nodes: [pr("pr", "open"), ticket("UNI-1", "done")] });
    at(1);
    expect(await evaluateWorkflowRule(fake.client as never, "UNI-1")).toBe(0);

    at(10);
    const result = await reconcileJiraWorkspace(WS, {
      search: async () => [{ key: "UNI-1", fields: { updated: "2026-11-10T00:00:00.000+0000" } }],
    });
    expect(result.replayed).toEqual([]);
    expect(fake.tables.findings).toEqual([]);

    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(fake.tables.findings).toEqual([expect.objectContaining({ idempotency_key: "RULE_2:1:pr:UNI-1:done_not_merged" })]);
  });

  it("treats a record with no grace period as zero hours", async () => {
    world({ grace: null });
    at(0);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
  });
});

describe("Rule 2 sweep scope", () => {
  it("ignores dismissed and revoked links and other workspaces", async () => {
    world({
      nodes: [pr("a"), ticket("UNI-1"), pr("b"), ticket("UNI-2"), pr("c", "merged", "ws-2"), ticket("OTH-1", "indeterminate", "ws-2")],
      edges: [tracks("a", "UNI-1", "dismissed"), tracks("b", "UNI-2", "revoked"), tracks("c", "OTH-1")],
    });
    at(5);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toEqual([]);
  });

  it("costs one request when no link is inconsistent", async () => {
    world({ nodes: [pr("pr", "merged"), ticket("UNI-1", "done")] });
    at(5);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.requests).toHaveLength(1);
  });

  it("reads past the first batch of links", async () => {
    const agreeing = Array.from({ length: 250 }, (_, i) => i);
    world({
      nodes: [...agreeing.flatMap((i) => [pr(`p${i}`), ticket(`UNI-${i}`, "done")]), pr("late"), ticket("UNI-999")],
      edges: [...agreeing.map((i) => tracks(`p${i}`, `UNI-${i}`)), { ...tracks("late", "UNI-999"), id: "zzz" }],
    });
    at(5);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(fake.requests.filter((r) => r.columns?.includes("from_node"))).toHaveLength(2);
  });
});

describe("Rule 2 source freshness", () => {
  it("holds back a due finding while the ticket's Jira project is stale", async () => {
    world({ checkpoints: [jiraCheckpoint(true)] });
    at(5);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("rule 2 skipped due links"));
    warn.mockRestore();
  });

  it("treats a project with no checkpoint as not current", async () => {
    world({ checkpoints: [jiraCheckpoint(false, "OTHER")] });
    at(5);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toEqual([]);
    vi.mocked(console.warn).mockRestore();
  });

  it("does not accept another workspace's checkpoint for the same project key", async () => {
    world({ checkpoints: [jiraCheckpoint(false, "UNI", "ws-2")] });
    at(5);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    vi.mocked(console.warn).mockRestore();
  });

  it("raises the finding on the first sweep after the source is current again", async () => {
    world({ checkpoints: [jiraCheckpoint(true)] });
    at(5);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    vi.mocked(console.warn).mockRestore();

    fake.tables.checkpoints = [jiraCheckpoint(false)];
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(fake.tables.findings).toEqual([
      expect.objectContaining({ idempotency_key: "RULE_2:1:pr:UNI-1:merged_not_done" }),
    ]);
  });

  it("checks freshness only for a link that is due, so an early transition costs no extra request", async () => {
    world();
    at(3);
    expect(await evaluateWorkflowRule(fake.client as never, "pr")).toBe(0);
    expect(fake.requests.filter((r) => r.table === "checkpoints")).toEqual([]);
  });
});

describe("Rule 2 workflow state map (T5)", () => {
  it("suppresses findings when a merged PR's ticket is in a mapped acceptable post-merge state", async () => {
    world({
      nodes: [
        pr("pr"),
        { ...ticket("UNI-1"), status: "In Review" },
      ],
    });
    fake.tables.workspaces = [{ id: WS, workflow_state_map: { acceptableAfterMerge: ["In Review", "QA"] } }];
    at(5);

    expect(await evaluateWorkflowRule(fake.client as never, "pr")).toBe(0);
    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(0);
    expect(fake.tables.findings).toEqual([]);
  });

  it("still fires past the grace window for an unmapped non-done status", async () => {
    world({
      nodes: [
        pr("pr"),
        { ...ticket("UNI-1"), status: "In Progress" },
      ],
    });
    fake.tables.workspaces = [{ id: WS, workflow_state_map: { acceptableAfterMerge: ["In Review", "QA"] } }];
    at(5);

    expect(await sweepWorkflowRule(fake.client as never, WS)).toBe(1);
    expect(fake.tables.findings).toEqual([
      expect.objectContaining({ idempotency_key: "RULE_2:1:pr:UNI-1:merged_not_done" }),
    ]);
  });
});
