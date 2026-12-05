import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";

process.env.INTEGRATION_ENCRYPTION_KEY = "test-key";
let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ admin: () => fake.client }));

const { reconcileGithubWorkspace } = await import("./github-reconcile");
const { processPullRequestDelivery } = await import("./pipeline");
const { recentlyClosedPullRequests } = await import("./github");

const WS = "ws-1";
const A = "a".repeat(40);
const B = "b".repeat(40);
const BASE = "c".repeat(40);

function setup() {
  fake = fakeSupabase({
    tables: {
      analysis_targets: [{ workspace_id: WS, repo_full_name: "acme/shop" }],
      nodes: [
        { id: "t7", workspace_id: WS, type: "Ticket", external_id: "UNI-7", valid_to: null },
        { id: "c7", workspace_id: WS, type: "Criterion", external_id: "UNI-7/AC-1", valid_to: null },
        { id: "pr1", workspace_id: WS, type: "PullRequest", external_id: "acme/shop#1", version: A },
      ],
    },
    rpc: {
      link_pull_request_event: (args) => ({
        status: "processed",
        eventId: `github:${String(args.p_delivery_id)}`,
        prNodeId: "pr2",
        keys: (args.p_keys as { key: string }[]).map((k) => ({ key: k.key, status: "linked" })),
      }),
      enqueue_verification: () => "job-1",
    },
  });
}

const pr = (number: number, head: string, title: string) => ({
  number,
  title,
  body: null,
  state: "open",
  head: { sha: head, ref: `feature/${number}` },
  base: { sha: BASE },
});

describe("GitHub reconciliation", () => {
  it("replays only the open pull requests whose head the graph has not seen, through the webhook path", async () => {
    setup();
    const results = await reconcileGithubWorkspace(WS, {
      openPullRequests: async () => [pr(1, A, "UNI-7 already seen"), pr(2, B, "UNI-7 missed webhook")],
      closedPullRequests: async () => [],
    });
    expect(results).toHaveLength(1);
    expect(results[0]!.replayed.map((r) => [r.number, r.head])).toEqual([[2, B]]);

    const link = fake.rpcCalls.find((c) => c.name === "link_pull_request_event")!;
    expect(link.args.p_delivery_id).toBe(`reconcile:acme/shop#2@${B}`);
    expect(fake.rpcCalls.filter((c) => c.name === "enqueue_verification").map((c) => c.args)).toEqual([
      { p_criterion_node_id: "c7", p_base_commit: BASE, p_head_commit: B },
    ]);
    expect(fake.tables.integration_deliveries).toEqual([expect.objectContaining({ vendor_delivery_id: `reconcile:acme/shop#2@${B}` })]);
  });

  it("reports a repository it could not read instead of failing the pass", async () => {
    setup();
    const results = await reconcileGithubWorkspace(WS, {
      closedPullRequests: async () => [],
      openPullRequests: async () => {
        throw new Error("GitHub /repos/acme/shop/pulls returned 404");
      },
    });
    expect(results).toEqual([{ repo: "acme/shop", open: 0, replayed: [], error: "GitHub /repos/acme/shop/pulls returned 404" }]);
    expect(fake.tables.checkpoints).toEqual([
      expect.objectContaining({ source_tool: "github", resource_id: "acme/shop", source_stale: true, stale_reason: "GitHub /repos/acme/shop/pulls returned 404" }),
    ]);

    await reconcileGithubWorkspace(WS, { openPullRequests: async () => [], closedPullRequests: async () => [] });
    expect(fake.tables.checkpoints[0]).toMatchObject({ source_stale: false, stale_reason: null, stale_since: null });
  });

  it("still reports the original failure when staleness cannot be recorded", async () => {
    fake = fakeSupabase({ tables: { analysis_targets: [{ workspace_id: WS, repo_full_name: "acme/shop" }] }, errors: { checkpoints: "permission denied" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const results = await reconcileGithubWorkspace(WS, { openPullRequests: async () => { throw new Error("outage"); }, closedPullRequests: async () => [] });
    expect(results[0]!.error).toBe("outage");
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("permission denied"));
    logged.mockRestore();
  });
});

describe("merges and closes whose webhook was lost", () => {
  const closed = (number: number, merged: boolean) => ({
    ...pr(number, A, "UNI-7 done"), state: "closed", merged, merged_at: merged ? "2026-12-04T10:00:00Z" : null, updated_at: "2026-12-04T10:00:00Z",
  });
  const run = (list: Record<string, unknown>[]) =>
    reconcileGithubWorkspace(WS, { openPullRequests: async () => [], closedPullRequests: async () => list });

  it("replays a merge the graph still holds as open, although the head is unchanged", async () => {
    setup();
    const [result] = await run([closed(1, true)]);
    expect(result!.replayed.map((r) => r.number)).toEqual([1]);
    const link = fake.rpcCalls.find((c) => c.name === "link_pull_request_event")!;
    expect(link.args).toMatchObject({ p_action: "closed", p_delivery_id: `reconcile:acme/shop#1@${A}:merged@2026-12-04T10:00:00Z` });
    expect(link.args.p_pr).toMatchObject({ state: "merged" });
  });

  it("leaves a merge it already holds alone", async () => {
    setup();
    fake.tables.nodes!.find((n) => n.id === "pr1")!.status = "merged";
    expect((await run([closed(1, true)]))[0]!.replayed).toEqual([]);
    expect(fake.rpcCalls).toEqual([]);
  });

  it("replays a reopening of a pull request it holds as closed", async () => {
    setup();
    fake.tables.nodes!.find((n) => n.id === "pr1")!.status = "closed";
    await reconcileGithubWorkspace(WS, {
      openPullRequests: async () => [{ ...pr(1, A, "UNI-7 again"), updated_at: "2026-12-05T09:00:00Z" }],
      closedPullRequests: async () => [],
    });
    expect(fake.rpcCalls.find((c) => c.name === "link_pull_request_event")!.args.p_action).toBe("reopened");
  });
});

describe("recently closed pull requests", () => {
  it("derives the merged flag and stops at the first one older than the window", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify([
        { number: 3, state: "closed", merged_at: "2026-12-04T00:00:00Z", updated_at: "2026-12-04T00:00:00Z" },
        { number: 2, state: "closed", merged_at: null, updated_at: "2026-12-03T00:00:00Z" },
        { number: 1, state: "closed", merged_at: null, updated_at: "2026-11-01T00:00:00Z" },
      ]));
    }) as unknown as typeof fetch;
    const found = await recentlyClosedPullRequests("tok", "acme/shop", new Date("2026-12-01T00:00:00Z"), fetchImpl);
    expect(found.map((p) => [p.number, p.merged])).toEqual([[3, true], [2, false]]);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("state=closed&sort=updated&direction=desc");
  });
});

describe("pull request deliveries", () => {
  it("find Jira keys in commit messages as well as the title", async () => {
    setup();
    const outcome = await processPullRequestDelivery(
      fake.client as never,
      { workspaceId: WS, deliveryId: "d1", payload: { action: "opened", number: 3, pull_request: pr(3, B, "Discounts"), repository: { full_name: "acme/shop" } }, rawHash: "h", receivedAt: new Date() },
      { commits: async () => [{ sha: "1234567890", message: "UNI-7: apply the code at checkout" }] },
    );
    expect(outcome.commitsRead).toBe(1);
    const keys = fake.rpcCalls.find((c) => c.name === "link_pull_request_event")!.args.p_keys;
    expect(keys).toEqual([{ key: "UNI-7", foundIn: ["commit:1234567"] }]);
  });

  it("still link from the title when commits cannot be read", async () => {
    setup();
    const outcome = await processPullRequestDelivery(
      fake.client as never,
      { workspaceId: WS, deliveryId: "d2", payload: { action: "edited", number: 4, pull_request: pr(4, B, "UNI-7 tidy"), repository: { full_name: "acme/shop" } }, rawHash: "h", receivedAt: new Date() },
      { commits: async () => { throw new Error("no token"); } },
    );
    expect(outcome.commitsRead).toBe("unavailable");
    expect(fake.rpcCalls.find((c) => c.name === "link_pull_request_event")!.args.p_keys).toEqual([{ key: "UNI-7", foundIn: ["title"] }]);
    expect(outcome.verification).toBeUndefined();
  });
});
